import { and, asc, count, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { cashShifts, memberships, orders, outletMembers, outlets, tenants } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { requireRoom } from "@/db/queries/subscriptions";
import { AppError } from "@/lib/errors";
import { OPEN_STATUSES } from "@/lib/order-status";
import { reachesAllOutlets, type StaffRole } from "@/lib/permissions";

export type Outlet = typeof outlets.$inferSelect;
export type OutletInput = Pick<Outlet, "name" | "address" | "phone" | "gstin" | "fssaiNumber" | "billPrefix" | "isActive" | "acceptingOrders">;

/** Active outlets this person may work at. */
export async function getStaffOutlets(tenantId: string, userId: string, role: StaffRole): Promise<Outlet[]> {
  const active = and(eq(outlets.tenantId, tenantId), eq(outlets.isActive, true));
  if (reachesAllOutlets(role)) return db.select().from(outlets).where(active).orderBy(asc(outlets.createdAt));
  const rows = await db
    .select({ outlet: outlets })
    .from(outlets)
    .innerJoin(outletMembers, eq(outletMembers.outletId, outlets.id))
    .innerJoin(memberships, eq(memberships.id, outletMembers.membershipId))
    .where(and(active, eq(memberships.userId, userId), eq(memberships.tenantId, tenantId)))
    .orderBy(asc(outlets.createdAt));
  return rows.map((r) => r.outlet);
}

export async function getOutlets(tenantId: string, opts: { onlyActive?: boolean } = {}) {
  return db
    .select()
    .from(outlets)
    .where(and(eq(outlets.tenantId, tenantId), opts.onlyActive ? eq(outlets.isActive, true) : undefined))
    .orderBy(asc(outlets.createdAt));
}

/** Creates an outlet, or updates it when `outletId` is given. */
export async function saveOutlet(
  actor: { tenantId: string; userId: string },
  outletId: string | null,
  data: OutletInput,
) {
  return db.transaction(async (tx) => {
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, actor.tenantId)).for("update");
    // Locking every outlet of the restaurant keeps "at least one active" true under concurrent edits.
    const all = await tx.select().from(outlets).where(eq(outlets.tenantId, actor.tenantId)).for("update");
    const others = all.filter((o) => o.id !== outletId);
    if (outletId && others.length === all.length) throw new AppError("This outlet was not found");
    if (others.some((o) => o.name.toLowerCase() === data.name.toLowerCase())) {
      throw new AppError("Another outlet has this name");
    }
    if (others.some((o) => o.billPrefix === data.billPrefix)) {
      throw new AppError("Another outlet uses these bill letters. Each outlet needs its own");
    }

    const wasOpen = all.find((o) => o.id === outletId)?.isActive ?? false;
    if (data.isActive && !wasOpen) await requireRoom(tx, actor.tenantId, "outlets");

    if (!outletId) {
      const [created] = await tx.insert(outlets).values({ ...data, tenantId: actor.tenantId }).returning();
      await logAudit(tx, { ...actor, outletId: created.id }, "outlet.create", `Added outlet ${created.name}`);
      return created;
    }

    if (!data.isActive) {
      if (!others.some((o) => o.isActive)) throw new AppError("At least one outlet must stay active");
      const [open] = await tx
        .select({ n: count() })
        .from(orders)
        .where(and(eq(orders.outletId, outletId), inArray(orders.status, OPEN_STATUSES)));
      const [shift] = await tx
        .select({ n: count() })
        .from(cashShifts)
        .where(and(eq(cashShifts.outletId, outletId), isNull(cashShifts.closedAt)));
      if (open.n > 0 || shift.n > 0) throw new AppError("Finish the open orders and close the shift at this outlet first");
    }
    const [updated] = await tx
      .update(outlets)
      .set({ ...data, updatedAt: new Date() })
      .where(and(eq(outlets.id, outletId), eq(outlets.tenantId, actor.tenantId)))
      .returning();
    await logAudit(tx, { ...actor, outletId }, "outlet.update", `Changed outlet ${updated.name}`);
    return updated;
  });
}
