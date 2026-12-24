import { and, desc, eq, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { platformAudit, platformCounters, platformSettings, tenants, users } from "@/db/schema";
import type { Tx } from "@/db/tx";

export type PlatformSettings = typeof platformSettings.$inferSelect;

export async function getPlatformSettings(tx: Tx | typeof db = db): Promise<PlatformSettings> {
  const [row] = await tx.select().from(platformSettings);
  return row;
}

/** `userId` is empty when the system did it by itself. */
export async function logPlatform(
  tx: Tx | typeof db,
  entry: { userId: string | null; tenantId?: string | null; action: string; summary: string; before?: unknown; after?: unknown },
) {
  await tx.insert(platformAudit).values(entry);
}

export async function getPlatformAudit(opts: { limit: number; tenantId?: string; before?: Date }) {
  return db
    .select({ log: platformAudit, userName: users.name, userEmail: users.email, tenantName: tenants.name })
    .from(platformAudit)
    .leftJoin(users, eq(users.id, platformAudit.userId))
    .leftJoin(tenants, eq(tenants.id, platformAudit.tenantId))
    .where(
      and(
        opts.tenantId ? eq(platformAudit.tenantId, opts.tenantId) : undefined,
        opts.before ? lt(platformAudit.createdAt, opts.before) : undefined,
      ),
    )
    .orderBy(desc(platformAudit.createdAt))
    .limit(opts.limit);
}

/** Runs inside the caller's transaction, so numbers never have gaps. */
export async function nextPlatformNumber(tx: Tx, kind: "invoice" | "credit", period: string) {
  const [row] = await tx
    .insert(platformCounters)
    .values({ kind, period, lastNumber: 1 })
    .onConflictDoUpdate({
      target: [platformCounters.kind, platformCounters.period],
      set: { lastNumber: sql`${platformCounters.lastNumber} + 1` },
    })
    .returning({ number: platformCounters.lastNumber });
  return row.number;
}
