import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  itemVariants,
  menuCategories,
  menuItemModifierGroups,
  menuItems,
  modifierGroups,
  modifiers,
} from "@/db/schema";
import { AppError } from "@/lib/errors";

// Every function here takes tenantId as a required first argument by
// convention — this is the app-layer tenant-isolation mechanism (see
// src/lib/tenant-context.ts), so it is a type error to fetch menu data
// without specifying which tenant it belongs to.

export async function getMenuCategories(tenantId: string) {
  return db
    .select()
    .from(menuCategories)
    .where(eq(menuCategories.tenantId, tenantId))
    .orderBy(asc(menuCategories.sortOrder), asc(menuCategories.name));
}

export async function getModifierGroups(tenantId: string) {
  const groups = await db
    .select()
    .from(modifierGroups)
    .where(eq(modifierGroups.tenantId, tenantId))
    .orderBy(asc(modifierGroups.name));
  const options = await db
    .select({ modifier: modifiers })
    .from(modifiers)
    .innerJoin(modifierGroups, eq(modifierGroups.id, modifiers.groupId))
    .where(eq(modifierGroups.tenantId, tenantId))
    .orderBy(asc(modifiers.sortOrder), asc(modifiers.name));
  return groups.map((g) => ({
    ...g,
    options: options.filter((o) => o.modifier.groupId === g.id).map((o) => o.modifier),
  }));
}
export type ModifierGroup = Awaited<ReturnType<typeof getModifierGroups>>[number];

/** Dishes with their sizes and add-on groups. */
export async function getMenuItems(tenantId: string, opts: { onlyAvailable?: boolean } = {}) {
  const conditions = [eq(menuItems.tenantId, tenantId)];
  if (opts.onlyAvailable) conditions.push(eq(menuItems.isAvailable, true));
  const [items, variants, groups, links] = await Promise.all([
    db.select().from(menuItems).where(and(...conditions)).orderBy(asc(menuItems.name)),
    db
      .select()
      .from(itemVariants)
      .where(eq(itemVariants.tenantId, tenantId))
      .orderBy(asc(itemVariants.sortOrder), asc(itemVariants.name)),
    getModifierGroups(tenantId),
    db
      .select({ itemId: menuItemModifierGroups.menuItemId, groupId: menuItemModifierGroups.groupId })
      .from(menuItemModifierGroups)
      .innerJoin(modifierGroups, eq(modifierGroups.id, menuItemModifierGroups.groupId))
      .where(eq(modifierGroups.tenantId, tenantId)),
  ]);
  return items.map((item) => ({
    ...item,
    variants: variants.filter((v) => v.menuItemId === item.id),
    groups: groups.filter((g) => links.some((l) => l.itemId === item.id && l.groupId === g.id)),
  }));
}
export type MenuItemWithOptions = Awaited<ReturnType<typeof getMenuItems>>[number];

export async function getMenuItemById(tenantId: string, itemId: string) {
  return (await getMenuItems(tenantId)).find((item) => item.id === itemId) ?? null;
}

/** `id` is set for a row that already exists, so renaming it keeps its recipe and open carts. */
type OptionRow = { id?: string; name: string; price: number };

/** Pairs submitted rows with stored ones, by id and otherwise by name. */
function matchOptions(current: { id: string; name: string }[], options: OptionRow[]) {
  const rows = options.map((option, sortOrder) => ({
    id: (current.find((c) => c.id === option.id) ?? (option.id ? undefined : current.find((c) => c.name === option.name)))?.id,
    name: option.name,
    price: option.price.toFixed(2),
    sortOrder,
  }));
  const used = new Set<string>();
  for (const row of rows) {
    if (row.id && used.has(row.id)) row.id = undefined;
    else if (row.id) used.add(row.id);
  }
  return { rows, removed: current.filter((c) => !used.has(c.id)).map((c) => c.id) };
}

export type MenuItemInput = {
  name: string;
  description?: string;
  price: string;
  categoryId?: string | null;
  imageUrl?: string | null;
  isVeg?: boolean;
  isAvailable?: boolean;
  taxRate?: string | null;
};

/** Creates a dish, or updates it when `itemId` is given, together with its sizes and add-on groups. */
export async function saveMenuItem(
  tenantId: string,
  itemId: string | null,
  data: MenuItemInput,
  sizes: OptionRow[],
  groupIds: string[],
) {
  return db.transaction(async (tx) => {
    if (data.categoryId) {
      const [category] = await tx
        .select({ id: menuCategories.id })
        .from(menuCategories)
        .where(and(eq(menuCategories.id, data.categoryId), eq(menuCategories.tenantId, tenantId)));
      if (!category) throw new AppError("This category was not found");
    }
    const [item] = itemId
      ? await tx
          .update(menuItems)
          .set({ ...data, updatedAt: new Date() })
          .where(and(eq(menuItems.tenantId, tenantId), eq(menuItems.id, itemId)))
          .returning()
      : await tx.insert(menuItems).values({ ...data, tenantId }).returning();
    if (!item) throw new AppError("This dish was not found");

    const current = await tx.select().from(itemVariants).where(eq(itemVariants.menuItemId, item.id));
    const { removed, rows } = matchOptions(current, sizes);
    if (removed.length > 0) await tx.delete(itemVariants).where(inArray(itemVariants.id, removed));
    const kept = rows.flatMap((r) => r.id ?? []);
    // Clear the old names first, or swapping two of them would clash halfway.
    if (kept.length > 0) await tx.update(itemVariants).set({ name: sql`id::text` }).where(inArray(itemVariants.id, kept));
    for (const { id, ...values } of rows) {
      if (id) await tx.update(itemVariants).set(values).where(eq(itemVariants.id, id));
      else await tx.insert(itemVariants).values({ ...values, tenantId, menuItemId: item.id });
    }

    await tx.delete(menuItemModifierGroups).where(eq(menuItemModifierGroups.menuItemId, item.id));
    if (groupIds.length > 0) {
      const own = await tx
        .select({ id: modifierGroups.id })
        .from(modifierGroups)
        .where(and(eq(modifierGroups.tenantId, tenantId), inArray(modifierGroups.id, groupIds)));
      if (own.length > 0) {
        await tx.insert(menuItemModifierGroups).values(own.map((g) => ({ menuItemId: item.id, groupId: g.id })));
      }
    }
    return item;
  });
}

/** Returns the address of the photo it replaces, so that the old file can go. */
export async function setMenuItemPhoto(tenantId: string, itemId: string, imageUrl: string) {
  return db.transaction(async (tx) => {
    const mine = and(eq(menuItems.tenantId, tenantId), eq(menuItems.id, itemId));
    const [item] = await tx.select({ imageUrl: menuItems.imageUrl }).from(menuItems).where(mine).for("update");
    if (!item) throw new AppError("This dish was not found");
    await tx.update(menuItems).set({ imageUrl, updatedAt: new Date() }).where(mine);
    return item.imageUrl;
  });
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

export async function saveModifierGroup(
  tenantId: string,
  groupId: string | null,
  data: { name: string; minSelect: number; maxSelect: number; options: OptionRow[] },
) {
  const { options, ...group } = data;
  return db.transaction(async (tx) => {
    const [clash] = await tx
      .select({ id: modifierGroups.id })
      .from(modifierGroups)
      .where(and(eq(modifierGroups.tenantId, tenantId), eq(modifierGroups.name, group.name)));
    if (clash && clash.id !== groupId) throw new AppError("Another add-on group has this name");
    const [saved] = groupId
      ? await tx
          .update(modifierGroups)
          .set(group)
          .where(and(eq(modifierGroups.id, groupId), eq(modifierGroups.tenantId, tenantId)))
          .returning()
      : await tx.insert(modifierGroups).values({ ...group, tenantId }).returning();
    if (!saved) throw new AppError("This add-on group was not found");
    const current = await tx.select().from(modifiers).where(eq(modifiers.groupId, saved.id));
    const { removed, rows } = matchOptions(current, options);
    if (removed.length > 0) await tx.delete(modifiers).where(inArray(modifiers.id, removed));
    const kept = rows.flatMap((r) => r.id ?? []);
    if (kept.length > 0) await tx.update(modifiers).set({ name: sql`id::text` }).where(inArray(modifiers.id, kept));
    for (const { id, ...values } of rows) {
      if (id) await tx.update(modifiers).set(values).where(eq(modifiers.id, id));
      else await tx.insert(modifiers).values({ ...values, groupId: saved.id });
    }
    return saved;
  });
}

export async function deleteModifierGroup(tenantId: string, groupId: string) {
  await db.delete(modifierGroups).where(and(eq(modifierGroups.id, groupId), eq(modifierGroups.tenantId, tenantId)));
}
