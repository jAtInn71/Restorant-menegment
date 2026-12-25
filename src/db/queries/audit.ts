import { and, desc, eq, lt } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, outlets, users } from "@/db/schema";
import type { Tx } from "@/db/tx";

/** Written in the same transaction as the change, so neither can exist without the other. */
export async function logAudit(
  tx: Tx,
  actor: { tenantId: string; outletId?: string | null; userId: string | null },
  action: string,
  summary: string,
  orderId?: string,
) {
  await tx.insert(auditLogs).values({
    tenantId: actor.tenantId,
    outletId: actor.outletId,
    userId: actor.userId,
    action,
    summary,
    orderId,
  });
}

export async function getAuditLogs(tenantId: string, opts: { limit: number; before?: Date }) {
  return db
    .select({ log: auditLogs, userName: users.name, userEmail: users.email, outletName: outlets.name })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.userId))
    .leftJoin(outlets, eq(outlets.id, auditLogs.outletId))
    .where(and(eq(auditLogs.tenantId, tenantId), opts.before ? lt(auditLogs.createdAt, opts.before) : undefined))
    .orderBy(desc(auditLogs.createdAt))
    .limit(opts.limit);
}
