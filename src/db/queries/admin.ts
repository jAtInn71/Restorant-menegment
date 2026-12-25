import { and, asc, count, desc, eq, gt, ilike, isNotNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { announcements, leads, memberships, plans, platformSettings, subscriptionInvoices, subscriptions, tenants, users } from "@/db/schema";
import { getPlatformSettings, logPlatform, type PlatformSettings } from "@/db/queries/platform";
import { disableTwoStep, endLogins } from "@/db/queries/users";
import type { Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { fromPaise, toPaise } from "@/lib/money";
import { PLATFORM_ROLE_LABELS, type PlatformRole } from "@/lib/platform";
import type { planSchema } from "@/lib/validation";
import type { z } from "zod";

export const ADMIN_PAGE_SIZE = 25;
const contains = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

/** Only the fields that changed, so the history stays readable. */
function changes<T extends Record<string, unknown>>(before: T, after: Partial<T>) {
  const keys = Object.keys(after).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
  const pick = (from: Record<string, unknown>) => Object.fromEntries(keys.map((k) => [k, from[k]]));
  return { keys, before: pick(before), after: pick(after) };
}

// ============ People ============

export async function searchUsers(opts: { q?: string; staffOnly?: boolean; page: number }) {
  const like = opts.q && contains(opts.q);
  const filter = and(
    like ? or(ilike(users.email, like), ilike(users.name, like), ilike(users.phone, like)) : undefined,
    opts.staffOnly ? isNotNull(users.platformRole) : undefined,
  );
  const [rows, total] = await Promise.all([
    db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        platformRole: users.platformRole,
        verified: sql<boolean>`${users.emailVerified} IS NOT NULL`,
        twoStep: sql<boolean>`${users.totpEnabledAt} IS NOT NULL`,
        disabledAt: users.disabledAt,
        createdAt: users.createdAt,
        restaurants: sql<{ id: string; name: string; role: string }[]>`coalesce((
          SELECT jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'role', m.role) ORDER BY t.name)
          FROM ${memberships} m JOIN ${tenants} t ON t.id = m.tenant_id
          WHERE m.user_id = "users"."id" AND m.role <> 'customer'), '[]'::jsonb)`,
      })
      .from(users)
      .where(filter)
      .orderBy(desc(users.createdAt), desc(users.id))
      .limit(ADMIN_PAGE_SIZE)
      .offset((opts.page - 1) * ADMIN_PAGE_SIZE),
    db.$count(users, filter),
  ]);
  return { rows, total };
}

async function changeUser(
  adminId: string,
  userId: string,
  action: string,
  work: (tx: Tx, user: typeof users.$inferSelect) => Promise<{ summary: string; before?: unknown; after?: unknown }>,
) {
  await db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!user) throw new AppError("This person was not found");
    await logPlatform(tx, { userId: adminId, action, ...(await work(tx, user)) });
  });
}

// So that nobody can lock the last super admin out by mistake.
const notYourself = (adminId: string, userId: string) => {
  if (adminId === userId) throw new AppError("You cannot do this to your own account. Ask another super admin");
};

export async function setUserDisabled(adminId: string, userId: string, disabled: boolean) {
  notYourself(adminId, userId);
  await changeUser(adminId, userId, disabled ? "user.disable" : "user.enable", async (tx, user) => {
    await tx.update(users).set({ disabledAt: disabled ? new Date() : null }).where(eq(users.id, userId));
    if (disabled) await endLogins(tx, userId);
    return { summary: `${disabled ? "Switched off" : "Switched on"} the account ${user.email}` };
  });
}

export const endUserLogins = (adminId: string, userId: string) =>
  changeUser(adminId, userId, "user.logout", async (tx, user) => {
    await endLogins(tx, userId);
    return { summary: `Logged ${user.email} out on every device` };
  });

export async function resetUserTwoStep(adminId: string, userId: string) {
  notYourself(adminId, userId);
  await changeUser(adminId, userId, "user.two_step", async (tx, user) => {
    if (!user.totpEnabledAt) throw new AppError("Two-step login is not on for this person");
    await disableTwoStep(tx, userId);
    return { summary: `Removed two-step login from ${user.email}` };
  });
}

export async function setPlatformRole(adminId: string, userId: string, role: PlatformRole | null) {
  notYourself(adminId, userId);
  await changeUser(adminId, userId, "user.role", async (tx, user) => {
    if (role && !user.emailVerified) throw new AppError("This person has to confirm their email first");
    if (role && user.disabledAt) throw new AppError("This account is switched off");
    await tx.update(users).set({ platformRole: role }).where(eq(users.id, userId));
    return {
      summary: role ? `${user.email} is now ${PLATFORM_ROLE_LABELS[role]}` : `${user.email} is no longer platform staff`,
      before: user.platformRole,
      after: role,
    };
  });
}

export const noteResetSent = async (adminId: string, userId: string) =>
  changeUser(adminId, userId, "user.reset", async (_tx, user) => ({ summary: `Sent a password link to ${user.email}` }));

// ============ Plans and settings ============

type PlanData = z.output<typeof planSchema>;

export async function savePlan(adminId: string, planId: string | null, input: PlanData) {
  const rupees = (price: number | null) => (price === null ? null : fromPaise(toPaise(price)));
  const data = { ...input, monthlyPrice: rupees(input.monthlyPrice), yearlyPrice: rupees(input.yearlyPrice) };
  await db.transaction(async (tx) => {
    if (!planId) {
      const code = data.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      if (!code) throw new AppError("Use letters or numbers in the name");
      const [created] = await tx.insert(plans).values({ ...data, code }).onConflictDoNothing({ target: plans.code }).returning();
      if (!created) throw new AppError("There is already a plan with this name");
      return logPlatform(tx, { userId: adminId, action: "plan.create", summary: `Added the plan ${data.name}`, after: data });
    }
    const [old] = await tx.select().from(plans).where(eq(plans.id, planId)).for("update");
    if (!old) throw new AppError("This plan was not found");
    const diff = changes(old, data);
    if (diff.keys.length === 0) return;
    await tx.update(plans).set({ ...data, updatedAt: new Date() }).where(eq(plans.id, planId));
    await logPlatform(tx, { userId: adminId, action: "plan.update", summary: `Changed the plan ${data.name}`, before: diff.before, after: diff.after });
  });
}

export const countByPlan = () =>
  db.select({ planId: subscriptions.planId, n: count() }).from(subscriptions).groupBy(subscriptions.planId);

export async function saveSettings(adminId: string, data: Omit<PlatformSettings, "id" | "updatedAt">) {
  await db.transaction(async (tx) => {
    const old = await getPlatformSettings(tx);
    const diff = changes(old, data);
    if (diff.keys.length === 0) return;
    await tx.update(platformSettings).set({ ...data, updatedAt: new Date() }).where(eq(platformSettings.id, 1));
    await logPlatform(tx, { userId: adminId, action: "settings.update", summary: "Changed the platform settings", before: diff.before, after: diff.after });
  });
}

// ============ Invoices ============

export const INVOICE_FILTERS = ["open", "paid", "refunded", "void"] as const;

export async function searchInvoices(opts: { status?: string; page: number }) {
  const status = INVOICE_FILTERS.find((s) => s === opts.status);
  const filter = status && eq(subscriptionInvoices.status, status);
  const [rows, total] = await Promise.all([
    db
      .select({ invoice: subscriptionInvoices, tenantName: tenants.name })
      .from(subscriptionInvoices)
      .innerJoin(tenants, eq(tenants.id, subscriptionInvoices.tenantId))
      .where(filter)
      .orderBy(desc(subscriptionInvoices.createdAt), desc(subscriptionInvoices.id))
      .limit(ADMIN_PAGE_SIZE)
      .offset((opts.page - 1) * ADMIN_PAGE_SIZE),
    db.$count(subscriptionInvoices, filter),
  ]);
  return { rows, total };
}

// ============ Demo requests and announcements ============

export const getLeads = () =>
  db
    .select()
    .from(leads)
    .orderBy(sql`array_position(array['new','contacted','won','lost'], ${leads.status})`, desc(leads.createdAt))
    .limit(200);

export async function updateLead(adminId: string, leadId: string, data: Pick<typeof leads.$inferInsert, "status" | "note">) {
  await db.transaction(async (tx) => {
    const [lead] = await tx.update(leads).set({ ...data, updatedAt: new Date() }).where(eq(leads.id, leadId)).returning();
    if (!lead) throw new AppError("This request was not found");
    await logPlatform(tx, { userId: adminId, action: "lead.update", summary: `Demo request of ${lead.restaurant}: ${lead.status}` });
  });
}

export const getOpenAnnouncements = () =>
  db.select().from(announcements).where(gt(announcements.endsAt, sql`now()`)).orderBy(asc(announcements.endsAt));

export async function addAnnouncement(adminId: string, message: string, days: number) {
  await db.transaction(async (tx) => {
    await tx.insert(announcements).values({ message, endsAt: sql`now() + make_interval(days => ${days})` });
    await logPlatform(tx, { userId: adminId, action: "announcement.add", summary: `Announced for ${days} days: ${message}` });
  });
}

export async function endAnnouncement(adminId: string, id: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.update(announcements).set({ endsAt: sql`now()` }).where(eq(announcements.id, id)).returning();
    if (row) await logPlatform(tx, { userId: adminId, action: "announcement.end", summary: `Took down: ${row.message}` });
  });
}
