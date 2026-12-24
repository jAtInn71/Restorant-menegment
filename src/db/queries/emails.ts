import { and, desc, eq, inArray, lt, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { emails } from "@/db/schema";
import type { Tx } from "@/db/tx";
import { deliver, mailMode } from "@/lib/mail";

const MAX_ATTEMPTS = 6;

/** Joins the caller's transaction, so mail about something that was rolled back is never sent. */
export async function queueEmail(
  tx: Tx | typeof db,
  mail: { to: string; subject: string; body: string; /** Same key, same mail: sent only once. */ onceKey?: string },
) {
  await tx.insert(emails).values(mail).onConflictDoNothing({ target: emails.onceKey });
}

export async function sendWaitingEmails(now = new Date()) {
  // Taking them first, with a later retry time, means a crash or a second server never sends one twice at once.
  const due = await db
    .update(emails)
    .set({ attempts: sql`${emails.attempts} + 1`, sendAfter: sql`now() + make_interval(mins => 5 * (2 ^ ${emails.attempts})::int)` })
    .where(
      inArray(
        emails.id,
        db
          .select({ id: emails.id })
          .from(emails)
          .where(and(eq(emails.status, "waiting"), lte(emails.sendAfter, now)))
          .orderBy(emails.createdAt)
          .limit(20)
          .for("update", { skipLocked: true }),
      ),
    )
    .returning();
  for (const mail of due) {
    try {
      await deliver(mail);
      // On a developer's computer the text stays readable at /dev/mail.
      await db
        .update(emails)
        .set({ status: "sent", sentAt: new Date(), lastError: null, ...(mailMode() === "send" ? { body: "" } : {}) })
        .where(eq(emails.id, mail.id));
    } catch (err) {
      const giveUp = mail.attempts >= MAX_ATTEMPTS;
      await db
        .update(emails)
        .set({ status: giveUp ? "failed" : "waiting", lastError: String(err instanceof Error ? err.message : err).slice(0, 300) })
        .where(eq(emails.id, mail.id));
    }
  }
  return due.length;
}

export const getLatestEmails = (limit: number) => db.select().from(emails).orderBy(desc(emails.createdAt)).limit(limit);
export const deleteOldEmails = () =>
  db.delete(emails).where(and(inArray(emails.status, ["sent", "failed"]), lt(emails.createdAt, sql`now() - interval '400 days'`)));
