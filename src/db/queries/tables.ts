import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { orders, tables } from "@/db/schema";
import type { Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { OPEN_STATUSES } from "@/lib/order-status";
import { isUuid } from "@/lib/utils";

// Tables belong to one outlet. Callers pass an outlet id that
// requirePermission() has already checked the person may use.

type Scope = { tenantId: string; outletId: string };
const inScope = (scope: Scope, tableId: string) =>
  and(eq(tables.tenantId, scope.tenantId), eq(tables.outletId, scope.outletId), eq(tables.id, tableId));

export async function getTables(tenantId: string, outletId: string) {
  return db
    .select()
    .from(tables)
    .where(and(eq(tables.tenantId, tenantId), eq(tables.outletId, outletId)))
    .orderBy(asc(tables.name));
}

export async function getTableById(scope: Scope, tableId: string) {
  if (!isUuid(tableId)) return null;
  const [table] = await db.select().from(tables).where(inScope(scope, tableId)).limit(1);
  return table ?? null;
}

export type NewTable = {
  name: string;
  capacity: number;
};

export async function createTable(scope: Scope, data: NewTable) {
  const [created] = await db.insert(tables).values({ ...data, ...scope }).returning();
  return created;
}

export async function updateTable(scope: Scope, tableId: string, data: Partial<NewTable>) {
  const [updated] = await db
    .update(tables)
    .set({ ...data, updatedAt: new Date() })
    .where(inScope(scope, tableId))
    .returning();
  return updated ?? null;
}

async function assertNoOpenOrder(tx: Tx, scope: Scope, tableId: string) {
  await tx.select({ id: tables.id }).from(tables).where(inScope(scope, tableId)).for("update");
  const [open] = await tx
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.tableId, tableId), inArray(orders.status, OPEN_STATUSES)))
    .limit(1);
  if (open) throw new AppError("This table has an open order");
}

export async function updateTableStatus(
  scope: Scope,
  tableId: string,
  status: (typeof tables.$inferSelect)["status"],
) {
  return db.transaction(async (tx) => {
    if (status !== "occupied") await assertNoOpenOrder(tx, scope, tableId);
    const [updated] = await tx
      .update(tables)
      .set({ status, updatedAt: new Date() })
      .where(inScope(scope, tableId))
      .returning();
    return updated ?? null;
  });
}

export async function deleteTable(scope: Scope, tableId: string) {
  await db.transaction(async (tx) => {
    await assertNoOpenOrder(tx, scope, tableId);
    await tx.delete(tables).where(inScope(scope, tableId));
  });
}
