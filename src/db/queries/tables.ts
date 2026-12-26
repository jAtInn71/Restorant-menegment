import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { orders, outlets, reservations, tables } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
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
  const rows = await db
    .select()
    .from(tables)
    .where(and(eq(tables.tenantId, tenantId), eq(tables.outletId, outletId)))
    .orderBy(asc(tables.name));
  // Table 2 comes before Table 10.
  return rows.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
}

export async function getTableById(scope: Scope, tableId: string) {
  if (!isUuid(tableId)) return null;
  const [table] = await db.select().from(tables).where(inScope(scope, tableId)).limit(1);
  return table ?? null;
}

/** The table whose QR code was scanned, at an outlet that takes online orders. */
export async function getTableByToken(tenantId: string, token: string | undefined) {
  if (!token || !/^[0-9a-f]{32}$/.test(token)) return null;
  const [row] = await db
    .select({ table: tables, outlet: outlets })
    .from(tables)
    .innerJoin(outlets, eq(outlets.id, tables.outletId))
    .where(and(eq(tables.qrToken, token), eq(tables.tenantId, tenantId), eq(outlets.isActive, true)));
  return row ?? null;
}

/** Makes every printed or photographed copy of the old code useless. */
export async function renewTableCode(actor: Scope & { userId: string }, tableId: string) {
  await db.transaction(async (tx) => {
    const [table] = await tx
      .update(tables)
      .set({ qrToken: sql`replace(gen_random_uuid()::text, '-', '')`, updatedAt: new Date() })
      .where(inScope(actor, tableId))
      .returning();
    if (!table) throw new AppError("This table was not found");
    await logAudit(tx, actor, "table.qr", `Made a new QR code for table ${table.name}`);
  });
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
    const [booked] = await tx
      .select({ id: reservations.id })
      .from(reservations)
      .where(and(eq(reservations.tableId, tableId), inArray(reservations.status, ["booked", "seated"]), gt(reservations.endsAt, sql`now()`)))
      .limit(1);
    if (booked) throw new AppError("This table is booked. Give those guests another table first");
    await tx.delete(tables).where(inScope(scope, tableId));
  });
}
