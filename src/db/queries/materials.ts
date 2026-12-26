import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { materials, materialUnits, outletMaterialSettings } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import type { Actor, Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { from4, relatedUnits, to4, type StockUnit } from "@/lib/stock";

export type Material = typeof materials.$inferSelect;
export type MaterialUnits = { id: string; name: string; unit: StockUnit; units: { name: string; size: number }[] };
export type MaterialInput = Pick<Material, "name" | "code" | "category" | "unit" | "storagePlace" | "isActive">;

/** Materials with every unit they can be entered in: their own, related ones and packs. */
export async function getMaterialUnits(
  tx: Pick<Tx, "select">,
  tenantId: string,
  only?: string[],
): Promise<MaterialUnits[]> {
  if (only?.length === 0) return [];
  const rows = await tx
    .select({ id: materials.id, name: materials.name, unit: materials.unit })
    .from(materials)
    .where(and(eq(materials.tenantId, tenantId), only ? inArray(materials.id, only) : eq(materials.isActive, true)))
    .orderBy(asc(materials.name));
  const packs = await tx
    .select({ pack: materialUnits })
    .from(materialUnits)
    .innerJoin(materials, eq(materials.id, materialUnits.materialId))
    .where(eq(materials.tenantId, tenantId))
    .orderBy(asc(materialUnits.name));
  return rows.map((m) => ({
    ...m,
    units: [
      ...relatedUnits(m.unit),
      ...packs.filter((p) => p.pack.materialId === m.id).map((p) => ({ name: p.pack.name, size: Number(p.pack.size) })),
    ],
  }));
}

/** Once a unit is used in stock, recipes or purchases, changing it would silently change all of them. */
async function isInUse(tx: Pick<Tx, "execute">, materialId: string) {
  const { rows } = await tx.execute(sql`
    SELECT EXISTS (SELECT 1 FROM stock_movements WHERE material_id = ${materialId})
      OR EXISTS (SELECT 1 FROM recipe_lines WHERE material_id = ${materialId})
      OR EXISTS (SELECT 1 FROM purchase_order_lines WHERE material_id = ${materialId})
      OR EXISTS (SELECT 1 FROM goods_receipt_lines WHERE material_id = ${materialId})
      OR EXISTS (SELECT 1 FROM batch_lines WHERE material_id = ${materialId} OR output_id = ${materialId})
      OR EXISTS (SELECT 1 FROM supplier_materials WHERE material_id = ${materialId}) AS used`);
  return Boolean(rows[0].used);
}

export async function getMaterial(tenantId: string, materialId: string) {
  const [material] = await db
    .select()
    .from(materials)
    .where(and(eq(materials.id, materialId), eq(materials.tenantId, tenantId)));
  if (!material) return null;
  const [packs, inUse] = await Promise.all([
    db.select().from(materialUnits).where(eq(materialUnits.materialId, materialId)).orderBy(asc(materialUnits.name)),
    isInUse(db, materialId),
  ]);
  return { material, packs, inUse };
}

/** Creates a material, or updates it when `materialId` is given, together with its packs. */
export async function saveMaterial(
  actor: Actor,
  materialId: string | null,
  data: MaterialInput,
  packs: { name: string; size: number }[],
) {
  return db.transaction(async (tx) => {
    if (materialId) {
      const [current] = await tx
        .select()
        .from(materials)
        .where(and(eq(materials.id, materialId), eq(materials.tenantId, actor.tenantId)))
        .for("update");
      if (!current) throw new AppError("This material was not found");
      if (current.unit !== data.unit && (await isInUse(tx, materialId))) {
        throw new AppError(`${current.name} is already used in ${current.unit}. Add a new material to use another unit`);
      }
    }
    const [clash] = await tx
      .select({ name: materials.name, code: materials.code })
      .from(materials)
      .where(
        and(
          eq(materials.tenantId, actor.tenantId),
          materialId ? ne(materials.id, materialId) : undefined,
          sql`(lower(${materials.name}) = lower(${data.name}) OR lower(${materials.code}) = lower(${data.code}))`,
        ),
      );
    if (clash) {
      const sameName = clash.name.toLowerCase() === data.name.toLowerCase();
      throw new AppError(sameName ? "Another material has this name" : `The code ${data.code} is used by ${clash.name}`);
    }
    if (packs.some((p) => relatedUnits(data.unit).some((u) => u.name === p.name.toLowerCase()))) {
      throw new AppError(`${relatedUnits(data.unit).map((u) => u.name).join(" and ")} are already built in`);
    }

    const [saved] = materialId
      ? await tx.update(materials).set({ ...data, updatedAt: new Date() }).where(eq(materials.id, materialId)).returning()
      : await tx.insert(materials).values({ ...data, tenantId: actor.tenantId }).returning();
    await tx.delete(materialUnits).where(eq(materialUnits.materialId, saved.id));
    if (packs.length > 0) {
      await tx
        .insert(materialUnits)
        .values(packs.map((p) => ({ materialId: saved.id, name: p.name, size: from4(to4(p.size)) })));
    }
    await logAudit(tx, actor, "material.save", `${materialId ? "Changed" : "Added"} material ${saved.name}`);
    return saved;
  });
}

export async function saveStockLevels(
  actor: Actor,
  materialId: string,
  levels: { minStock: number; reorderQuantity: number },
) {
  const [own] = await getMaterialUnits(db, actor.tenantId, [materialId]);
  if (!own) throw new AppError("This material was not found");
  const values = { minStock: from4(to4(levels.minStock)), reorderQuantity: from4(to4(levels.reorderQuantity)) };
  await db
    .insert(outletMaterialSettings)
    .values({ outletId: actor.outletId, materialId, ...values })
    .onConflictDoUpdate({ target: [outletMaterialSettings.outletId, outletMaterialSettings.materialId], set: values });
}
