import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { menuCategories, menuItems } from "@/db/schema";

// Every function here takes tenantId as a required first argument by
// convention — this is the app-layer tenant-isolation mechanism (see
// src/lib/tenant-context.ts), so it is a type error to fetch menu data
// without specifying which tenant it belongs to.

export async function getMenuCategories(tenantId: string) {
  return db
    .select()
    .from(menuCategories)
    .where(eq(menuCategories.tenantId, tenantId))
    .orderBy(asc(menuCategories.sortOrder));
}

export async function getMenuItems(tenantId: string, opts: { onlyAvailable?: boolean } = {}) {
  const conditions = [eq(menuItems.tenantId, tenantId)];
  if (opts.onlyAvailable) conditions.push(eq(menuItems.isAvailable, true));
  return db
    .select()
    .from(menuItems)
    .where(and(...conditions))
    .orderBy(asc(menuItems.name));
}

export async function getMenuItemById(tenantId: string, itemId: string) {
  const [item] = await db
    .select()
    .from(menuItems)
    .where(and(eq(menuItems.tenantId, tenantId), eq(menuItems.id, itemId)))
    .limit(1);
  return item ?? null;
}

export type NewMenuItem = {
  name: string;
  description?: string;
  price: string;
  categoryId?: string | null;
  imageUrl?: string | null;
  isVeg?: boolean;
  isAvailable?: boolean;
};

export async function createMenuItem(tenantId: string, data: NewMenuItem) {
  const [created] = await db
    .insert(menuItems)
    .values({ ...data, tenantId })
    .returning();
  return created;
}

export async function updateMenuItem(
  tenantId: string,
  itemId: string,
  data: Partial<NewMenuItem>,
) {
  const [updated] = await db
    .update(menuItems)
    .set({ ...data, updatedAt: new Date() })
    .where(and(eq(menuItems.tenantId, tenantId), eq(menuItems.id, itemId)))
    .returning();
  return updated ?? null;
}

export async function deleteMenuItem(tenantId: string, itemId: string) {
  await db.delete(menuItems).where(and(eq(menuItems.tenantId, tenantId), eq(menuItems.id, itemId)));
}

export async function createMenuCategory(tenantId: string, name: string, sortOrder = 0) {
  const [created] = await db
    .insert(menuCategories)
    .values({ tenantId, name, sortOrder })
    .returning();
  return created;
}
