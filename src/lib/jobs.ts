import { sql } from "drizzle-orm";
import { db } from "@/db";
import { loginCodes, userTokens } from "@/db/schema";
import { deleteOldEmails, sendWaitingEmails } from "@/db/queries/emails";
import { deleteOldHealthRecords, recordJob } from "@/db/queries/health";
import { recheckGuestPayments } from "@/db/queries/guest-payments";
import { deleteOldMessages, sendWaitingMessages } from "@/db/queries/messages";
import { deleteOldLimits } from "@/db/queries/rate-limit";
import { runBilling } from "@/lib/collect";

const JOBS = [
  { name: "mail", everyMinutes: 1, work: sendWaitingEmails },
  { name: "messages", everyMinutes: 1, work: () => sendWaitingMessages() },
  { name: "guest-payments", everyMinutes: 5, work: () => recheckGuestPayments() },
  { name: "billing", everyMinutes: 10, work: () => runBilling() },
  {
    name: "clean-up",
    everyMinutes: 24 * 60,
    work: async () => {
      await deleteOldLimits();
      await db.delete(userTokens).where(sql`${userTokens.expiresAt} < now() - interval '30 days'`);
      await deleteOldEmails();
      await deleteOldMessages();
      await db.delete(loginCodes).where(sql`${loginCodes.expiresAt} < now()`);
      await deleteOldHealthRecords();
    },
  },
];
const LOCK = 7_340_512;

/** Runs what is due. With several servers only one of them works at a time. */
export async function runDueJobs() {
  await db.transaction(async (tx) => {
    // Held until the end, on its own connection; the jobs use others.
    const { rows } = await tx.execute<{ locked: boolean }>(sql`SELECT pg_try_advisory_xact_lock(${LOCK}) AS locked`);
    if (!rows[0].locked) return;
    const ran = await tx.execute<{ name: string; age: number }>(
      sql`SELECT name, extract(epoch FROM now() - started_at)::float8 / 60 AS age FROM job_runs`,
    );
    for (const job of JOBS) {
      const age = ran.rows.find((r) => r.name === job.name)?.age ?? Infinity;
      // Half a minute early is fine; skipping a whole round because of a few seconds is not.
      if (age >= job.everyMinutes - 0.5) await recordJob(job.name, job.work);
    }
  });
}

declare global {
  var _jobTimer: NodeJS.Timeout | undefined;
}

export function startJobs() {
  // `next dev` loads this file again after edits; the old timer must go.
  clearInterval(globalThis._jobTimer);
  let busy = false;
  globalThis._jobTimer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await runDueJobs();
    } catch (err) {
      console.error("Background jobs could not run:", err instanceof Error ? err.message : err);
    } finally {
      busy = false;
    }
  }, 60_000);
}
