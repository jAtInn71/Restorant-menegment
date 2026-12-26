import { and, asc, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { materials, stockCountLines, stockCounts, users } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { getMaterialUnits } from "@/db/queries/materials";
import { applyStock, lockLevels } from "@/db/queries/stock";
import type { Actor } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { from4, to4 } from "@/lib/stock";

/**
 * Hands in a count. The books are read at the same moment, so approving it
 * later corrects only the difference and keeps everything sold in between.
 */
export async function submitStockCount(actor: Actor, lines: { materialId: string; counted: number }[], note?: string) {
  return db.transaction(async (tx) => {
    const known = await getMaterialUnits(tx, actor.tenantId, lines.map((l) => l.materialId));
    if (known.length !== lines.length) throw new AppError("A material was not found");
    const [count] = await tx
      .insert(stockCounts)
      .values({ tenantId: actor.tenantId, outletId: actor.outletId, countedBy: actor.userId, note: note || null })
      .onConflictDoNothing()
      .returning();
    if (!count) throw new AppError("Another count is waiting for approval. Finish that one first");
    const levels = await lockLevels(tx, actor.outletId, lines.map((l) => l.materialId));
    await tx.insert(stockCountLines).values(
      lines.map((line) => {
        const level = levels.get(line.materialId)!;
        return {
          countId: count.id,
          materialId: line.materialId,
          expected: from4(level.quantity),
          counted: from4(to4(line.counted)),
          unitCost: level.unitCost.toFixed(8),
        };
      }),
    );
    await logAudit(tx, actor, "stock.count", `Counted ${lines.length} materials`);
    return count;
  });
}

export async function decideStockCount(actor: Actor, countId: string, approve: boolean) {
  return db.transaction(async (tx) => {
    const [count] = await tx
      .select()
      .from(stockCounts)
      .where(
        and(
          eq(stockCounts.id, countId),
          eq(stockCounts.tenantId, actor.tenantId),
          eq(stockCounts.outletId, actor.outletId),
        ),
      )
      .for("update");
    if (!count) throw new AppError("This count was not found at this outlet");
    if (count.status !== "waiting") throw new AppError(`This count was already ${count.status}`);
    await tx
      .update(stockCounts)
      .set({ status: approve ? "approved" : "rejected", decidedBy: actor.userId, decidedAt: new Date() })
      .where(eq(stockCounts.id, countId));
    if (approve) {
      const lines = await tx.select().from(stockCountLines).where(eq(stockCountLines.countId, countId));
      await applyStock(
        tx,
        actor,
        lines.map((line) => ({
          materialId: line.materialId,
          kind: "count",
          quantity: to4(line.counted) - to4(line.expected),
          sourceKey: `count:${countId}`,
          sourceId: countId,
        })),
      );
    }
    await logAudit(tx, actor, approve ? "stock.count_approve" : "stock.count_reject", `${approve ? "Approved" : "Rejected"} a stock count`);
  });
}

const decider = alias(users, "decider");

export async function getStockCounts(outletId: string) {
  return db
    .select({
      count: stockCounts,
      countedByName: users.name,
      materials: sql<number>`(SELECT COUNT(*)::int FROM stock_count_lines l WHERE l.count_id = ${stockCounts.id})`,
      differenceValue: sql<string>`(SELECT COALESCE(SUM((l.counted - l.expected) * l.unit_cost), 0) FROM stock_count_lines l WHERE l.count_id = ${stockCounts.id})`,
    })
    .from(stockCounts)
    .leftJoin(users, eq(users.id, stockCounts.countedBy))
    .where(eq(stockCounts.outletId, outletId))
    .orderBy(desc(stockCounts.createdAt))
    .limit(30);
}

export async function getStockCount(outletId: string, countId: string) {
  const [row] = await db
    .select({ count: stockCounts, countedByName: users.name, decidedByName: decider.name })
    .from(stockCounts)
    .leftJoin(users, eq(users.id, stockCounts.countedBy))
    .leftJoin(decider, eq(decider.id, stockCounts.decidedBy))
    .where(and(eq(stockCounts.id, countId), eq(stockCounts.outletId, outletId)));
  if (!row) return null;
  const lines = await db
    .select({
      line: stockCountLines,
      name: materials.name,
      unit: materials.unit,
      // Goods or waste written down after the count may already explain the difference.
      changedSince: sql<boolean>`EXISTS (SELECT 1 FROM stock_movements m
        WHERE m.outlet_id = ${outletId} AND m.material_id = ${stockCountLines.materialId}
          AND m.kind IN ('opening', 'purchase', 'purchase_reversal', 'waste', 'transfer_in', 'transfer_out', 'used', 'made') AND m.order_item_id IS NULL
          AND m.created_at > ${row.count.createdAt.toISOString()}::timestamptz)`,
    })
    .from(stockCountLines)
    .innerJoin(materials, eq(materials.id, stockCountLines.materialId))
    .where(eq(stockCountLines.countId, countId))
    .orderBy(asc(materials.name));
  return { ...row, lines };
}
