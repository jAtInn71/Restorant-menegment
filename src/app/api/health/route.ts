import { sql } from "drizzle-orm";
import { db } from "@/db";

export const dynamic = "force-dynamic";

/** For an uptime alert: fails when the database is gone or the background jobs have stopped. */
export async function GET() {
  try {
    const { rows } = await db.execute<{ ok: boolean }>(
      sql`SELECT coalesce(max(started_at) > now() - interval '10 minutes', false)
        OR now() - pg_postmaster_start_time() < interval '10 minutes' AS ok FROM job_runs`,
    );
    return Response.json({ ok: rows[0].ok, database: true, jobs: rows[0].ok }, { status: rows[0].ok ? 200 : 503 });
  } catch {
    return Response.json({ ok: false, database: false }, { status: 503 });
  }
}
