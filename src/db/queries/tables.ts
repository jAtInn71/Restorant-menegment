import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { tables } from "@/db/schema";

// Same tenant-scoped convention as menu.ts — tenantId is always the first
// argument so it's a type error to fetch table data without a tenant.

export async function getTables(tenantId: string) {
  return db.select().from(tables).where(eq(tables.tenantId, tenantId)).orderBy(asc(tables.name));
}

export async function getTableById(tenantId: string, tableId: string) {
  const [table] = await db
    .select()
    .from(tables)
    .where(and(eq(tables.tenantId, tenantId), eq(tables.id, tableId)))
    .limit(1);
  return table ?? null;
}

export type NewTable = {
  name: string;
  capacity: number;
};

export async function createTable(tenantId: string, data: NewTable) {
  const [created] = await db
    .insert(tables)
    .values({ ...data, tenantId })
    .returning();
  return created;
}

export async function updateTable(tenantId: string, tableId: string, data: Partial<NewTable>) {
  const [updated] = await db
    .update(tables)
    .set({ ...data, updatedAt: new Date() })
    .where(and(eq(tables.tenantId, tenantId), eq(tables.id, tableId)))
    .returning();
  return updated ?? null;
}

export async function updateTableStatus(
  tenantId: string,
  tableId: string,
  status: (typeof tables.$inferSelect)["status"],
) {
  const [updated] = await db
    .update(tables)
    .set({ status, updatedAt: new Date() })
    .where(and(eq(tables.tenantId, tenantId), eq(tables.id, tableId)))
    .returning();
  return updated ?? null;
}

export async function deleteTable(tenantId: string, tableId: string) {
  await db.delete(tables).where(and(eq(tables.tenantId, tenantId), eq(tables.id, tableId)));
}
