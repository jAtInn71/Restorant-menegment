import { and, count, desc, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { emails, errorLog, jobRuns, webhookEvents } from "@/db/schema";

/** Same error at the same place is one line with a count, so a busy evening cannot fill the disk. */
export async function recordError(input: { message: string; route: string; digest?: string }) {
  const message = input.message.split("\n")[0].slice(0, 500);
  // Ids and numbers differ every time; without them equal errors look equal.
  const fingerprint = `${input.route}|${message.replace(/[0-9a-f-]{36}|\d+/gi, "#")}`.slice(0, 700);
  await db
    .insert(errorLog)
    .values({ fingerprint, message, route: input.route })
    .onConflictDoUpdate({
      target: errorLog.fingerprint,
      set: { hits: sql`${errorLog.hits} + 1`, lastAt: sql`now()`, message },
    });
}

export async function recordJob(name: string, work: () => Promise<unknown>) {
  await db
    .insert(jobRuns)
    .values({ name, startedAt: new Date() })
    .onConflictDoUpdate({ target: jobRuns.name, set: { startedAt: new Date() } });
  let lastError: string | null = null;
  try {
    await work();
  } catch (err) {
    lastError = String(err instanceof Error ? err.message : err).slice(0, 2000);
    console.error(`Job ${name} failed:`, err);
  }
  await db.update(jobRuns).set({ finishedAt: new Date(), lastError }).where(eq(jobRuns.name, name));
}

export const getErrors = () => db.select().from(errorLog).orderBy(desc(errorLog.lastAt)).limit(50);
export const clearError = (fingerprint: string) => db.delete(errorLog).where(eq(errorLog.fingerprint, fingerprint));
export const getJobs = () => db.select().from(jobRuns).orderBy(jobRuns.name);
export const getWebhookProblems = () =>
  db.select().from(webhookEvents).where(isNull(webhookEvents.handledAt)).orderBy(desc(webhookEvents.createdAt)).limit(50);
/** For a problem that a person has solved by hand. */
export const settleWebhookProblem = (eventId: string) =>
  db.update(webhookEvents).set({ handledAt: new Date() }).where(eq(webhookEvents.eventId, eventId));

export async function getMailHealth() {
  const [row] = await db
    .select({
      waiting: sql<number>`count(*) FILTER (WHERE ${emails.status} = 'waiting')::int`,
      failed: sql<number>`count(*) FILTER (WHERE ${emails.status} = 'failed')::int`,
      total: count(),
    })
    .from(emails);
  const troubled = await db
    .select({ id: emails.id, to: emails.to, subject: emails.subject, status: emails.status, lastError: emails.lastError, createdAt: emails.createdAt })
    .from(emails)
    .where(isNotNull(emails.lastError))
    .orderBy(desc(emails.createdAt))
    .limit(20);
  return { ...row, troubled };
}

export const deleteOldHealthRecords = () =>
  Promise.all([
    db.delete(errorLog).where(lt(errorLog.lastAt, sql`now() - interval '90 days'`)),
    db.delete(webhookEvents).where(and(isNotNull(webhookEvents.handledAt), lt(webhookEvents.createdAt, sql`now() - interval '90 days'`))),
  ]);
