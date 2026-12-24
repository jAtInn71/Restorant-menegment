import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { itemVariants, materials, menuItems, modifierGroups, modifiers, orderItems, recipeLines, stockBalances } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { getMenuItems, getModifierGroups } from "@/db/queries/menu";
import { recipeQuantity } from "@/db/queries/stock";
import { getMaterialUnits } from "@/db/queries/materials";
import { lockRequest, type Actor, type Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { calculateTotals } from "@/lib/money";
import { relatedUnits, type StockUnit } from "@/lib/stock";

export const RECIPE_KINDS = ["dish", "size", "addon"] as const;
export type RecipeKind = (typeof RECIPE_KINDS)[number];
export type RecipeLineInput = { materialId: string; quantity: number; unit: StockUnit };
const COLUMN = { dish: "menuItemId", size: "variantId", addon: "modifierId" } as const;

/** The dish, size or add-on, if it is this restaurant's. */
async function findTarget(tx: Pick<Tx, "select">, tenantId: string, kind: RecipeKind, id: string) {
  if (kind === "dish") {
    const [dish] = await tx
      .select({
        name: menuItems.name,
        // Written out because Drizzle would shorten it to "id", the size's own.
        hasSizes: sql<boolean>`EXISTS (SELECT 1 FROM item_variants v WHERE v.menu_item_id = "menu_items"."id")`,
      })
      .from(menuItems)
      .where(and(eq(menuItems.id, id), eq(menuItems.tenantId, tenantId)));
    return dish ?? null;
  }
  const [row] =
    kind === "size"
      ? await tx
          .select({ name: sql<string>`${menuItems.name} || ' (' || ${itemVariants.name} || ')'` })
          .from(itemVariants)
          .innerJoin(menuItems, eq(menuItems.id, itemVariants.menuItemId))
          .where(and(eq(itemVariants.id, id), eq(itemVariants.tenantId, tenantId)))
      : await tx
          .select({ name: sql<string>`${modifierGroups.name} || ': ' || ${modifiers.name}` })
          .from(modifiers)
          .innerJoin(modifierGroups, eq(modifierGroups.id, modifiers.groupId))
          .where(and(eq(modifiers.id, id), eq(modifierGroups.tenantId, tenantId)));
  return row ? { name: row.name, hasSizes: false } : null;
}

export async function getRecipe(tenantId: string, kind: RecipeKind, id: string) {
  const target = await findTarget(db, tenantId, kind, id);
  if (!target || target.hasSizes) return null;
  const lines = await db
    .select()
    .from(recipeLines)
    .where(and(eq(recipeLines.tenantId, tenantId), eq(recipeLines[COLUMN[kind]], id)))
    .orderBy(asc(recipeLines.sortOrder));
  return { name: target.name, lines };
}

/** Replaces the recipe. Orders already started keep what they used, because the ledger recorded it. */
export async function saveRecipe(actor: Actor, kind: RecipeKind, id: string, lines: RecipeLineInput[]) {
  return db.transaction(async (tx) => {
    await lockRequest(tx, actor.tenantId, `recipe:${id}`);
    const target = await findTarget(tx, actor.tenantId, kind, id);
    if (!target) throw new AppError("This dish was not found");
    if (target.hasSizes) throw new AppError(`${target.name} has sizes. Give each size its own recipe`);
    const known = await getMaterialUnits(tx, actor.tenantId, lines.map((l) => l.materialId));
    for (const line of lines) {
      const material = known.find((m) => m.id === line.materialId);
      if (!material) throw new AppError("A material in the recipe was not found");
      if (!relatedUnits(material.unit).some((u) => u.name === line.unit)) {
        throw new AppError(`${material.name} cannot be measured in ${line.unit}`);
      }
      if (recipeQuantity({ quantity: String(line.quantity), unit: line.unit }, material.unit) < 1) {
        throw new AppError(`The quantity of ${material.name} is too small. Keep this material in a smaller unit`);
      }
    }
    await tx.delete(recipeLines).where(eq(recipeLines[COLUMN[kind]], id));
    if (lines.length > 0) {
      await tx.insert(recipeLines).values(
        lines.map((line, sortOrder) => ({
          ...line,
          quantity: line.quantity.toFixed(3),
          tenantId: actor.tenantId,
          [COLUMN[kind]]: id,
          sortOrder,
        })),
      );
    }
    await logAudit(tx, actor, "recipe.save", `Changed the recipe of ${target.name} (${lines.length} materials)`);
  });
}

type CostTenant = { id: string; taxRate: string; pricesIncludeTax: boolean };

/** Cost and profit of every dish, size and add-on, at the outlet's current average material cost. */
export async function getDishCosts(tenant: CostTenant, outletId: string) {
  const [items, groups, lines, sold] = await Promise.all([
    getMenuItems(tenant.id),
    getModifierGroups(tenant.id),
    db
      .select({ line: recipeLines, material: materials.name, stockUnit: materials.unit, unitCost: stockBalances.unitCost })
      .from(recipeLines)
      .innerJoin(materials, eq(materials.id, recipeLines.materialId))
      .leftJoin(stockBalances, and(eq(stockBalances.materialId, materials.id), eq(stockBalances.outletId, outletId)))
      .where(eq(recipeLines.tenantId, tenant.id)),
    db
      .select({
        itemId: orderItems.menuItemId,
        variantId: orderItems.variantId,
        quantity: sql<number>`SUM(${orderItems.quantity})::int`,
      })
      .from(orderItems)
      .where(
        and(
          eq(orderItems.tenantId, tenant.id),
          sql`${orderItems.status} <> 'voided' AND ${orderItems.createdAt} > now() - interval '30 days'`,
        ),
      )
      .groupBy(orderItems.menuItemId, orderItems.variantId),
  ]);

  const describe = (kind: RecipeKind, id: string, name: string, price: string, taxRate: string) => {
    const own = lines.filter((l) => l.line[COLUMN[kind]] === id);
    // Tax is not the restaurant's money, so profit is worked out on the price without it.
    const net = calculateTotals([{ price, quantity: 1, taxRate }], { pricesIncludeTax: tenant.pricesIncludeTax }).taxable / 100;
    const cost = own.reduce((sum, l) => sum + (recipeQuantity(l.line, l.stockUnit) / 10_000) * Number(l.unitCost ?? 0), 0);
    return {
      kind,
      id,
      name,
      price: Number(price),
      net,
      cost,
      profit: net - cost,
      costPercent: net > 0 ? (cost / net) * 100 : null,
      hasRecipe: own.length > 0,
      /** Never bought at this outlet, so the cost shown is too low. */
      unpriced: own.filter((l) => !(Number(l.unitCost ?? 0) > 0)).map((l) => l.material),
    };
  };
  const dishes = items.flatMap((item) => {
    const taxRate = item.taxRate ?? tenant.taxRate;
    const soldOf = (variantId: string | null) =>
      sold
        .filter((s) => s.itemId === item.id && (variantId === null || s.variantId === variantId))
        .reduce((sum, s) => sum + s.quantity, 0);
    return item.variants.length > 0
      ? item.variants.map((v) => ({
          ...describe("size", v.id, `${item.name} (${v.name})`, v.price, taxRate),
          sold: soldOf(v.id),
        }))
      : [{ ...describe("dish", item.id, item.name, item.price, taxRate), sold: soldOf(null) }];
  });
  const addons = groups.flatMap((g) =>
    g.options.map((o) => describe("addon", o.id, `${g.name}: ${o.name}`, o.price, tenant.taxRate)),
  );
  return { dishes, addons };
}
export type DishCost = Awaited<ReturnType<typeof getDishCosts>>["addons"][number];
