import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, count, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { loginCodes, users, userTokens } from "@/db/schema";
import { queueEmail } from "@/db/queries/emails";
import { queueLoginCode } from "@/db/queries/messages";
import { getPlatformSettings } from "@/db/queries/platform";
import type { Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { siteUrl } from "@/lib/mail";
import { hashLoginCode, hashToken, matchTotp, newRecoveryCodes, newToken, newTotpSecret, sameText, seal, unseal } from "@/lib/two-step";

export type User = typeof users.$inferSelect;

/** Emails are stored lowercase; a unique index on lower(email) backs this up. */
const normalizeEmail = (email: string) => email.trim().toLowerCase();

export async function findUserByEmail(email: string) {
  const [user] = await db.select().from(users).where(eq(users.email, normalizeEmail(email))).limit(1);
  return user ?? null;
}

export async function getUser(userId: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  return user ?? null;
}

export async function countAllUsers() {
  const [row] = await db.select({ total: count() }).from(users);
  return row?.total ?? 0;
}

export type NewUser = {
  email: string;
  passwordHash: string;
  name?: string;
};

export async function createUser(data: NewUser) {
  const [created] = await db.insert(users).values({ ...data, email: normalizeEmail(data.email) }).returning();
  return created;
}

export const hashPassword = (password: string) => bcrypt.hash(password, 12);

// ============ Links by email ============

const LINKS = {
  verify_email: { hours: 48, path: "/verify-email" },
  reset_password: { hours: 1, path: "/reset-password" },
} as const;
type LinkKind = keyof typeof LINKS;

async function newLink(tx: Tx, userId: string, kind: LinkKind) {
  const token = newToken();
  // A new link replaces older ones of the same kind.
  await tx.delete(userTokens).where(and(eq(userTokens.userId, userId), eq(userTokens.kind, kind), isNull(userTokens.usedAt)));
  await tx.insert(userTokens).values({
    userId,
    kind,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + LINKS[kind].hours * 3_600_000),
  });
  return siteUrl(`${LINKS[kind].path}/${token}`);
}

export async function sendVerification({ email, ...user }: Pick<User, "id" | "email" | "name">) {
  if (!email) return;
  await db.transaction(async (tx) => {
    const { productName } = await getPlatformSettings(tx);
    const link = await newLink(tx, user.id, "verify_email");
    await queueEmail(tx, {
      to: email,
      subject: `Confirm your email for ${productName}`,
      body: `Hello ${user.name ?? ""},\n\nOpen this link to confirm your email address:\n${link}\n\nIt works for 2 days. If you did not sign up, ignore this mail.`,
    });
  });
}

/** Says nothing about whether the account exists; the caller must not either. */
export async function sendPasswordReset(email: string) {
  const user = await findUserByEmail(email);
  if (!user?.email || user.disabledAt) return;
  const to = user.email;
  await db.transaction(async (tx) => {
    const { productName } = await getPlatformSettings(tx);
    const link = await newLink(tx, user.id, "reset_password");
    await queueEmail(tx, {
      to,
      subject: `Choose a new password for ${productName}`,
      body: `Hello ${user.name ?? ""},\n\nOpen this link to choose a new password:\n${link}\n\nIt works once, for 1 hour. If you did not ask for this, ignore this mail. Your password stays the same.`,
    });
  });
}

const openLink = (token: string, kind: LinkKind) =>
  and(
    eq(userTokens.tokenHash, hashToken(token)),
    eq(userTokens.kind, kind),
    isNull(userTokens.usedAt),
    gt(userTokens.expiresAt, sql`now()`),
  );

export async function isLinkOpen(token: string, kind: LinkKind) {
  const rows = await db.select({ id: userTokens.id }).from(userTokens).where(openLink(token, kind));
  return rows.length > 0;
}

/** Marking it used and reading it is one step, so a link can never work twice. */
async function spendLink(tx: Tx, token: string, kind: LinkKind) {
  const [row] = await tx.update(userTokens).set({ usedAt: new Date() }).where(openLink(token, kind)).returning();
  if (!row) throw new AppError("This link was already used or is too old. Ask for a new one");
  return row.userId;
}

export async function verifyEmail(token: string) {
  await db.transaction(async (tx) => {
    const userId = await spendLink(tx, token, "verify_email");
    await tx.update(users).set({ emailVerified: new Date(), updatedAt: new Date() }).where(eq(users.id, userId));
  });
}

export async function resetPassword(token: string, passwordHash: string) {
  await db.transaction(async (tx) => {
    const userId = await spendLink(tx, token, "reset_password");
    await tx
      .update(users)
      // The link arrived in their inbox, which also proves the address.
      .set({ passwordHash, emailVerified: sql`coalesce(${users.emailVerified}, now())`, updatedAt: new Date() })
      .where(eq(users.id, userId));
    await endLogins(tx, userId);
  });
}

// ============ Login by phone code ============

const CODE_MINUTES = 10;
const CODE_TRIES = 5;

/** `place` is what the message calls us: the restaurant's name, or the product's. */
export async function sendLoginCode(phone: string, place: string) {
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const values = { codeHash: hashLoginCode(phone, code), tries: 0, expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000) };
  await db.transaction(async (tx) => {
    await tx.insert(loginCodes).values({ phone, ...values }).onConflictDoUpdate({ target: loginCodes.phone, set: values });
    await queueLoginCode(tx, phone, code, place);
  });
}

/**
 * The guest behind a phone number, if the code is right. A code works once and
 * for a few tries. Accounts with a password are never opened this way: whoever
 * takes over a phone number must not get into a restaurant's books.
 */
export async function loginWithCode(phone: string, code: string): Promise<User | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(loginCodes).where(eq(loginCodes.phone, phone)).for("update");
    if (!row || row.expiresAt <= new Date() || row.tries >= CODE_TRIES) return null;
    if (!sameText(row.codeHash, hashLoginCode(phone, code))) {
      await tx.update(loginCodes).set({ tries: row.tries + 1 }).where(eq(loginCodes.phone, phone));
      return null;
    }
    await tx.delete(loginCodes).where(eq(loginCodes.phone, phone));
    const isGuest = and(eq(users.phone, phone), isNotNull(users.phoneVerified));
    const [known] = await tx.select().from(users).where(isGuest);
    if (known) return known;
    const [created] = await tx.insert(users).values({ phone, phoneVerified: new Date() }).returning();
    return created;
  });
}

// ============ Logins ============

export async function endLogins(tx: Tx | typeof db, userId: string) {
  await tx.update(users).set({ sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, userId));
}

export async function changePassword(userId: string, current: string, next: string) {
  const user = await getUser(userId);
  if (!user?.passwordHash || !(await bcrypt.compare(current, user.passwordHash))) {
    throw new AppError("Your current password is not right");
  }
  const passwordHash = await hashPassword(next);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash, updatedAt: new Date() }).where(eq(users.id, userId));
    await endLogins(tx, userId);
  });
}

/** Makes a new secret. It does nothing until a first code proves the phone has it. */
export async function startTwoStep(userId: string) {
  const user = await getUser(userId);
  if (!user || user.totpEnabledAt) throw new AppError("Two-step login is already on");
  if (user.totpSecret) return { secret: unseal(user.totpSecret), email: user.email };
  const secret = newTotpSecret();
  await db.update(users).set({ totpSecret: seal(secret) }).where(and(eq(users.id, userId), isNull(users.totpEnabledAt)));
  return { secret, email: user.email };
}

/** Returns the recovery codes, which are shown this once. */
export async function enableTwoStep(userId: string, code: string) {
  return db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!user?.totpSecret || user.totpEnabledAt) throw new AppError("Open this page again and start over");
    const step = matchTotp(unseal(user.totpSecret), code, 0);
    if (step === null) throw new AppError("That code is not right. Check the time on your phone and try the newest code");
    const codes = newRecoveryCodes();
    await tx
      .update(users)
      .set({ totpEnabledAt: new Date(), totpLastStep: step, recoveryCodes: codes.map(hashToken), updatedAt: new Date() })
      .where(eq(users.id, userId));
    return codes;
  });
}

/** Accepts a phone code or a recovery code. Either works once. */
export async function checkTwoStep(userId: string, code: string) {
  return db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!user?.totpSecret || !user.totpEnabledAt) return false;
    const typed = code.trim().toLowerCase();
    if (/^\d{6}$/.test(typed)) {
      const step = matchTotp(unseal(user.totpSecret), typed, user.totpLastStep);
      if (step === null) return false;
      await tx.update(users).set({ totpLastStep: step }).where(eq(users.id, userId));
      return true;
    }
    const hash = hashToken(typed);
    if (!user.recoveryCodes.includes(hash)) return false;
    await tx.update(users).set({ recoveryCodes: user.recoveryCodes.filter((c) => c !== hash) }).where(eq(users.id, userId));
    return true;
  });
}

export async function disableTwoStep(tx: Tx | typeof db, userId: string) {
  await tx
    .update(users)
    .set({ totpSecret: null, totpEnabledAt: null, totpLastStep: 0, recoveryCodes: [], updatedAt: new Date() })
    .where(eq(users.id, userId));
}
