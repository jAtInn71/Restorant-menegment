import { sql } from "drizzle-orm";
import { db } from "@/db";
import { outletCounters } from "@/db/schema";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Who is acting, and at which outlet. Every staff change is limited to and recorded against this. */
export type Actor = { tenantId: string; outletId: string; userId: string };

/** Today's calendar date at the restaurant, as YYYY-MM-DD. */
export function businessDate(timeZone: string, at = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** India's financial year runs April to March: 2026-12-24 is "26-27". */
export function financialYear(day: string) {
  const [year, month] = day.split("-").map(Number);
  const start = month >= 4 ? year : year - 1;
  return `${String(start % 100).padStart(2, "0")}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** Runs inside the caller's transaction, so a failed bill gives its number back and leaves no gap. */
export async function nextNumber(tx: Tx, outletId: string, kind: (typeof outletCounters.$inferInsert)["kind"], period: string) {
  const [row] = await tx
    .insert(outletCounters)
    .values({ outletId, kind, period, lastNumber: 1 })
    .onConflictDoUpdate({
      target: [outletCounters.outletId, outletCounters.kind, outletCounters.period],
      set: { lastNumber: sql`${outletCounters.lastNumber} + 1` },
    })
    .returning({ number: outletCounters.lastNumber });
  return row.number;
}

/** Makes repeated submits of one request wait for each other, so the second can see the first's result. */
export async function lockRequest(tx: Tx, tenantId: string, requestKey: string | undefined) {
  if (requestKey) await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${tenantId + requestKey}, 0))`);
}
