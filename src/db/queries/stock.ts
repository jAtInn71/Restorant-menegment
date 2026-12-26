import { and, asc, desc, eq, inArray, isNotNull, lt, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  goodsReceipts,
  itemVariants,
  materials,
  menuItems,
  orderItems,
  outletMaterialSettings,
  recipeLines,
  stockBalances,
  stockMovements,
  users,
  type ModifierSnapshot,
} from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { getMaterialUnits } from "@/db/queries/materials";
import { lockRequest, type Actor, type Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import {
  bringsValue,
  from4,
  issue,
  receive,
  relatedUnits,
  replay,
  to4,
  type Level,
  type StockUnit,
  type WasteReason,
} from "@/lib/stock";

type Kind = (typeof stockMovements.$inferInsert)["kind"];
/** Quantities and values here are the whole ten-thousandths of src/lib/stock.ts, plus for in and minus for out. */
type Change = {
  materialId: string;
  kind: Exclude<Kind, "cost" | "purchase_reversal">;
  quantity: number;
  /** What incoming goods are worth. Left out, the current average cost is used. */
  value?: number;
  sourceKey: string;
  sourceId?: string;
  orderItemId?: string;
  reason?: WasteReason;
  note?: string | null;
};
type NewMovement = typeof stockMovements.$inferInsert;

/**
 * Locks the stock of these materials at the outlet, always in the same order,
 * and always as the last lock of a transaction (after order, table, shift and
 * counter), so two people can never block each other.
 */
export async function lockLevels(tx: Tx, outletId: string, materialIds: string[]) {
  const ids = [...new Set(materialIds)].sort();
  const levels = new Map<string, Level>();
  if (ids.length === 0) return levels;
  await tx
    .insert(stockBalances)
    .values(ids.map((materialId) => ({ outletId, materialId })))
    .onConflictDoNothing();
  const rows = await tx
    .select()
    .from(stockBalances)
    .where(and(eq(stockBalances.outletId, outletId), inArray(stockBalances.materialId, ids)))
    .orderBy(asc(stockBalances.materialId))
    .for("update");
  for (const row of rows) {
    levels.set(row.materialId, { quantity: to4(row.quantity), value: to4(row.value), unitCost: Number(row.unitCost) });
  }
  return levels;
}

async function saveLevel(tx: Tx, outletId: string, materialId: string, level: Level) {
  await tx
    .update(stockBalances)
    .set({ quantity: from4(level.quantity), value: from4(level.value), unitCost: level.unitCost.toFixed(8) })
    .where(and(eq(stockBalances.outletId, outletId), eq(stockBalances.materialId, materialId)));
}

const movement = (actor: Actor, change: Omit<Change, "kind" | "value"> & { kind: Kind; value: number }): NewMovement => ({
  ...change,
  tenantId: actor.tenantId,
  outletId: actor.outletId,
  createdBy: actor.userId,
  quantity: from4(change.quantity),
  value: from4(change.value),
});

/** The only way stock changes: adds ledger lines, moves the balances with them, and returns the lines. */
export async function applyStock(tx: Tx, actor: Actor, changes: Change[]) {
  const real = changes.filter((c) => c.quantity !== 0);
  if (real.length === 0) return [];
  const levels = await lockLevels(tx, actor.outletId, real.map((c) => c.materialId));
  const rows: NewMovement[] = [];
  for (const change of real) {
    const before = levels.get(change.materialId)!;
    const priced = bringsValue(change.kind, change.quantity);
    // Goods put back keep the value they left with, unless stock is below zero and has no average to join.
    if (change.value !== undefined && (priced || before.quantity >= 0)) {
      const { level, correction } = receive(before, change.quantity, change.value);
      rows.push(movement(actor, { ...change, value: change.value }));
      if (correction !== 0) rows.push(costCorrection(actor, change, correction));
      levels.set(change.materialId, level);
    } else {
      const { level, value } = issue(before, -change.quantity);
      rows.push(movement(actor, { ...change, value: 0 - value }));
      levels.set(change.materialId, level);
    }
  }
  await tx.insert(stockMovements).values(rows);
  for (const [materialId, level] of levels) await saveLevel(tx, actor.outletId, materialId, level);
  return rows;
}

const costCorrection = (actor: Actor, cause: Pick<Change, "materialId" | "sourceKey" | "sourceId">, value: number) =>
  movement(actor, {
    materialId: cause.materialId,
    sourceId: cause.sourceId,
    sourceKey: `${cause.sourceKey}:cost`,
    kind: "cost",
    quantity: 0,
    value,
  });

/**
 * Takes a wrongly entered receipt back out. Dishes sold since then were costed
 * with its price, so the ledger is replayed without it to find the right value.
 */
export async function takeBackReceipt(
  tx: Tx,
  actor: Actor,
  receiptId: string,
  reason: string,
) {
  const received = await tx
    .select()
    .from(stockMovements)
    .where(and(eq(stockMovements.sourceId, receiptId), eq(stockMovements.kind, "purchase")))
    .orderBy(asc(stockMovements.seq));
  const levels = await lockLevels(tx, actor.outletId, received.map((m) => m.materialId));
  const undone = await tx
    .select({ id: goodsReceipts.id })
    .from(goodsReceipts)
    .where(and(eq(goodsReceipts.outletId, actor.outletId), isNotNull(goodsReceipts.reversedAt)));
  const skip = new Set([receiptId, ...undone.map((r) => r.id)]);

  for (const [materialId, current] of levels) {
    const history = await tx
      .select({
        kind: stockMovements.kind,
        quantity: stockMovements.quantity,
        value: stockMovements.value,
        sourceId: stockMovements.sourceId,
      })
      .from(stockMovements)
      .where(and(eq(stockMovements.outletId, actor.outletId), eq(stockMovements.materialId, materialId)))
      .orderBy(asc(stockMovements.seq));
    const target = replay(
      history
        .filter((m) => !((m.kind === "purchase" || m.kind === "purchase_reversal") && skip.has(m.sourceId ?? "")))
        .map((m) => ({ kind: m.kind, quantity: to4(m.quantity), value: to4(m.value) })),
    );
    const lines = received.filter((m) => m.materialId === materialId);
    await tx.insert(stockMovements).values(
      lines.map((m) =>
        movement(actor, {
          materialId,
          kind: "purchase_reversal",
          quantity: -to4(m.quantity),
          value: -to4(m.value),
          sourceKey: `undo:${m.sourceKey}`,
          sourceId: receiptId,
          note: reason,
        }),
      ),
    );
    const plain = current.value - lines.reduce((sum, m) => sum + to4(m.value), 0);
    if (target.value !== plain) {
      await tx
        .insert(stockMovements)
        .values(
          costCorrection(actor, { materialId, sourceId: receiptId, sourceKey: `undo:${receiptId}` }, target.value - plain),
        );
    }
    await saveLevel(tx, actor.outletId, materialId, target);
  }
}

// ============ Stock used by orders ============

type UsedItem = Pick<typeof orderItems.$inferSelect, "id" | "menuItemId" | "variantId" | "quantity"> & {
  modifiers: ModifierSnapshot[];
};
type RecipeTarget = { menuItemId?: string | null; variantId?: string | null; modifierIds?: string[] };

/** Material needed for one serving, from the recipe of its size (or the dish) and of each add-on. */
async function getServings(tx: Pick<Tx, "select">, tenantId: string, targets: RecipeTarget[]) {
  const columns = {
    menuItemId: targets.filter((t) => !t.variantId).flatMap((t) => t.menuItemId ?? []),
    variantId: targets.flatMap((t) => t.variantId ?? []),
    modifierId: targets.flatMap((t) => t.modifierIds ?? []),
  };
  const lines: { line: typeof recipeLines.$inferSelect; stockUnit: StockUnit }[] = [];
  for (const [column, ids] of Object.entries(columns) as [keyof typeof columns, string[]][]) {
    if (ids.length === 0) continue;
    lines.push(
      ...(await tx
        .select({ line: recipeLines, stockUnit: materials.unit })
        .from(recipeLines)
        .innerJoin(materials, eq(materials.id, recipeLines.materialId))
        .where(and(eq(recipeLines.tenantId, tenantId), inArray(recipeLines[column], ids)))),
    );
  }
  return (target: RecipeTarget) => {
    const own = target.variantId ? { variantId: target.variantId } : { menuItemId: target.menuItemId };
    const matches = lines.filter(
      ({ line }) =>
        ("variantId" in own ? line.variantId === own.variantId : line.menuItemId && line.menuItemId === own.menuItemId) ||
        (line.modifierId && target.modifierIds?.includes(line.modifierId)),
    );
    const needs = new Map<string, number>();
    for (const { line, stockUnit } of matches) {
      needs.set(line.materialId, (needs.get(line.materialId) ?? 0) + recipeQuantity(line, stockUnit));
    }
    return needs;
  };
}

/** A recipe line in the material's own unit, in ten-thousandths but not rounded yet. */
export function recipeQuantity(line: { quantity: string; unit: StockUnit }, stockUnit: StockUnit) {
  const size = relatedUnits(stockUnit).find((u) => u.name === line.unit)?.size ?? 0;
  return Number(line.quantity) * size * 10_000;
}

/** Called once per item, when the kitchen starts it. Dishes without a recipe use nothing. */
export async function takeStockForItems(tx: Tx, actor: Actor, items: UsedItem[]) {
  if (items.length === 0) return;
  const target = (i: UsedItem) => ({ ...i, modifierIds: i.modifiers.map((m) => m.id) });
  const servingOf = await getServings(tx, actor.tenantId, items.map(target));
  await applyStock(
    tx,
    actor,
    items.flatMap((item) =>
      [...servingOf(target(item))].map(([materialId, need]) => ({
        materialId,
        kind: "sale" as const,
        quantity: -Math.round(need * item.quantity),
        sourceKey: `sale:${item.id}`,
        orderItemId: item.id,
      })),
    ),
  );
}

/**
 * Food that was started and then removed: what it used moves from sales to
 * waste. Nothing was put back, so the stock itself does not change.
 */
export async function wasteVoidedItem(
  tx: Tx,
  actor: Actor,
  item: { id: string; quantity: number },
  voided: { rowId: string; quantity: number },
  note: string,
) {
  const used = await tx
    .select({
      materialId: stockMovements.materialId,
      quantity: sql<string>`SUM(${stockMovements.quantity})`,
      value: sql<string>`SUM(${stockMovements.value})`,
    })
    .from(stockMovements)
    .where(and(eq(stockMovements.orderItemId, item.id), eq(stockMovements.kind, "sale")))
    .groupBy(stockMovements.materialId);
  const share = (total: string) =>
    voided.quantity === item.quantity ? to4(total) : Math.round((to4(total) * voided.quantity) / item.quantity);
  const rows = used.flatMap((u) => {
    const [quantity, value] = [share(u.quantity), share(u.value)];
    if (quantity === 0) return [];
    const base = { materialId: u.materialId, orderItemId: item.id };
    return [
      movement(actor, { ...base, kind: "sale", quantity: 0 - quantity, value: 0 - value, sourceKey: `void:${voided.rowId}` }),
      movement(actor, { ...base, kind: "waste", quantity, value, reason: "cancelled", note, sourceKey: `void-waste:${voided.rowId}` }),
    ];
  });
  if (rows.length > 0) await tx.insert(stockMovements).values(rows);
}

// ============ Waste and opening stock ============

export type WasteInput = {
  target: { materialId: string } | { menuItemId: string } | { variantId: string };
  quantity: number;
  /** For a material: its own unit, a related one or a pack. */
  unit?: string;
  reason: WasteReason;
  note?: string;
  requestKey?: string;
};

export async function recordWaste(actor: Actor, input: WasteInput) {
  return db.transaction(async (tx) => {
    await lockRequest(tx, actor.tenantId, input.requestKey);
    const key = `waste:${input.requestKey ?? crypto.randomUUID()}`;
    const [done] = await tx
      .select({ id: stockMovements.id })
      .from(stockMovements)
      .where(and(eq(stockMovements.tenantId, actor.tenantId), eq(stockMovements.sourceKey, key)))
      .limit(1);
    if (done) return;

    let name: string;
    let used: [string, number][];
    const { target } = input;
    if ("materialId" in target) {
      const [material] = await getMaterialUnits(tx, actor.tenantId, [target.materialId]);
      if (!material) throw new AppError("This material was not found");
      const unit = material.units.find((u) => u.name === input.unit);
      if (!unit) throw new AppError(`Choose a unit for ${material.name}`);
      name = `${input.quantity} ${unit.name} of ${material.name}`;
      used = [[material.id, to4(input.quantity * unit.size)]];
    } else {
      const [dish] =
        "variantId" in target
          ? await tx
              .select({ name: sql<string>`${menuItems.name} || ' (' || ${itemVariants.name} || ')'` })
              .from(itemVariants)
              .innerJoin(menuItems, eq(menuItems.id, itemVariants.menuItemId))
              .where(and(eq(itemVariants.id, target.variantId), eq(itemVariants.tenantId, actor.tenantId)))
          : await tx
              .select({ name: menuItems.name })
              .from(menuItems)
              .where(and(eq(menuItems.id, target.menuItemId), eq(menuItems.tenantId, actor.tenantId)));
      if (!dish) throw new AppError("This dish was not found");
      const servings = (await getServings(tx, actor.tenantId, [target]))(target);
      if (servings.size === 0) throw new AppError(`${dish.name} has no recipe yet, so its materials are not known`);
      name = `${input.quantity} × ${dish.name}`;
      used = [...servings].map(([id, need]) => [id, Math.round(need * input.quantity)]);
    }
    if (used.every(([, quantity]) => quantity === 0)) throw new AppError("This quantity is too small to record");

    const sourceId = crypto.randomUUID();
    await applyStock(
      tx,
      actor,
      used.map(([materialId, quantity]) => ({
        materialId,
        kind: "waste",
        quantity: -quantity,
        reason: input.reason,
        note: [name, input.note].filter(Boolean).join(": "),
        sourceKey: key,
        sourceId,
      })),
    );
    await logAudit(tx, actor, "stock.waste", `Recorded waste: ${name} (${input.reason.replace("_", " ")})`);
  });
}

/** Undoes a waste entry made by mistake with opposite lines. */
export async function undoWaste(actor: Actor, wasteId: string) {
  return db.transaction(async (tx) => {
    await lockRequest(tx, actor.tenantId, wasteId);
    const lines = await tx
      .select()
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.sourceId, wasteId),
          eq(stockMovements.outletId, actor.outletId),
          eq(stockMovements.kind, "waste"),
        ),
      );
    if (lines.length === 0) throw new AppError("This entry was not found");
    if (lines.some((l) => Number(l.quantity) > 0)) throw new AppError("This entry was already undone");
    await applyStock(
      tx,
      actor,
      lines.map((l) => ({
        materialId: l.materialId,
        kind: "waste",
        quantity: -to4(l.quantity),
        value: -to4(l.value),
        reason: l.reason ?? undefined,
        note: `Undone: ${l.note}`,
        sourceKey: `undo:${l.sourceKey}`,
        sourceId: wasteId,
      })),
    );
    await logAudit(tx, actor, "stock.waste_undo", `Undid a waste entry: ${lines[0].note}`);
  });
}

/** What was already on the shelf when the restaurant started keeping stock. Once per material and outlet. */
export async function setOpeningStock(actor: Actor, materialId: string, quantity: number, unitCost: number) {
  return db.transaction(async (tx) => {
    const [material] = await getMaterialUnits(tx, actor.tenantId, [materialId]);
    if (!material) throw new AppError("This material was not found");
    await lockLevels(tx, actor.outletId, [materialId]);
    const [started] = await tx
      .select({ id: stockMovements.id })
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.outletId, actor.outletId),
          eq(stockMovements.materialId, materialId),
          inArray(stockMovements.kind, ["opening", "purchase", "count", "transfer_in", "made"]),
        ),
      )
      .limit(1);
    if (started) throw new AppError("Stock already started for this material. Use a stock count to correct it");
    await applyStock(tx, actor, [
      {
        materialId,
        kind: "opening",
        quantity: to4(quantity),
        value: to4(quantity * unitCost),
        sourceKey: `opening:${actor.outletId}`,
      },
    ]);
    await logAudit(tx, actor, "stock.opening", `Opening stock: ${quantity} ${material.unit} of ${material.name}`);
  });
}

// ============ Reading ============

export type StockRow = Awaited<ReturnType<typeof getStock>>[number];

export function stockState(row: { quantity: number; minStock: number }) {
  if (row.quantity < 0) return "negative" as const;
  return row.minStock > 0 && row.quantity <= row.minStock ? ("low" as const) : ("ok" as const);
}

/** Every material with what the outlet has of it. Plain numbers, in the material's own unit and rupees. */
export async function getStock(tenantId: string, outletId: string, opts: { materialId?: string } = {}) {
  const rows = await db
    .select({ material: materials, balance: stockBalances, settings: outletMaterialSettings })
    .from(materials)
    .leftJoin(stockBalances, and(eq(stockBalances.materialId, materials.id), eq(stockBalances.outletId, outletId)))
    .leftJoin(
      outletMaterialSettings,
      and(eq(outletMaterialSettings.materialId, materials.id), eq(outletMaterialSettings.outletId, outletId)),
    )
    .where(and(eq(materials.tenantId, tenantId), opts.materialId ? eq(materials.id, opts.materialId) : undefined))
    .orderBy(sql`${materials.category} NULLS LAST`, asc(materials.name));
  return rows.map(({ material, balance, settings }) => {
    const row = {
      ...material,
      quantity: Number(balance?.quantity ?? 0),
      value: Number(balance?.value ?? 0),
      unitCost: Number(balance?.unitCost ?? 0),
      minStock: Number(settings?.minStock ?? 0),
      reorderQuantity: Number(settings?.reorderQuantity ?? 0),
    };
    return { ...row, state: stockState(row) };
  });
}

/** Materials in use that are low or below zero. */
export async function getStockAlerts(tenantId: string, outletId: string) {
  return (await getStock(tenantId, outletId)).filter((row) => row.isActive && row.state !== "ok");
}

export async function getMovements(
  outletId: string,
  opts: { materialId?: string; kinds?: Kind[]; before?: number; limit: number },
) {
  return db
    .select({ movement: stockMovements, material: materials.name, unit: materials.unit, userName: users.name })
    .from(stockMovements)
    .innerJoin(materials, eq(materials.id, stockMovements.materialId))
    .leftJoin(users, eq(users.id, stockMovements.createdBy))
    .where(
      and(
        eq(stockMovements.outletId, outletId),
        opts.materialId ? eq(stockMovements.materialId, opts.materialId) : undefined,
        opts.kinds ? inArray(stockMovements.kind, opts.kinds) : undefined,
        opts.before ? lt(stockMovements.seq, opts.before) : undefined,
      ),
    )
    .orderBy(desc(stockMovements.seq))
    .limit(opts.limit);
}

/** What came in and went out on each of the last days, in money. A changed price moves nothing, so it does not count. */
export async function getStockDays(outletId: string, timeZone: string, days: number) {
  const result = await db.execute<{ day: string; came_in: string; went_out: string }>(sql`
    SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
           COALESCE(SUM(m.value) FILTER (WHERE m.quantity > 0), 0) AS came_in,
           COALESCE(-SUM(m.value) FILTER (WHERE m.quantity < 0), 0) AS went_out
    FROM generate_series(
      date_trunc('day', now() AT TIME ZONE ${timeZone}) - make_interval(days => ${days - 1}::int),
      date_trunc('day', now() AT TIME ZONE ${timeZone}), interval '1 day') AS d(day)
    LEFT JOIN stock_movements m ON m.outlet_id = ${outletId}
      AND m.created_at >= d.day AT TIME ZONE ${timeZone} AND m.created_at < (d.day + interval '1 day') AT TIME ZONE ${timeZone}
    GROUP BY d.day ORDER BY d.day
  `);
  return result.rows.map((row) => ({ day: row.day, in: Number(row.came_in), out: Number(row.went_out) }));
}

/** Dishes and sizes (by id) for which the outlet does not have enough material for even one serving. */
export async function getShortDishes(tenantId: string, outletId: string) {
  const rows = await db
    .select({ line: recipeLines, stockUnit: materials.unit, quantity: stockBalances.quantity })
    .from(recipeLines)
    .innerJoin(materials, eq(materials.id, recipeLines.materialId))
    .leftJoin(stockBalances, and(eq(stockBalances.materialId, materials.id), eq(stockBalances.outletId, outletId)))
    .where(eq(recipeLines.tenantId, tenantId));
  const short = new Set<string>();
  for (const { line, stockUnit, quantity } of rows) {
    const target = line.variantId ?? line.menuItemId;
    if (target && recipeQuantity(line, stockUnit) > to4(quantity ?? 0)) short.add(target);
  }
  return short;
}

/** Adds the ledger up again and compares it with the stored balances. Empty when all is well. */
export async function findBalanceErrors(outletId: string) {
  const { rows } = await db.execute(sql`
    SELECT b.material_id, b.quantity, b.value, COALESCE(SUM(m.quantity), 0) AS ledger_quantity, COALESCE(SUM(m.value), 0) AS ledger_value
    FROM stock_balances b
    LEFT JOIN stock_movements m ON m.outlet_id = b.outlet_id AND m.material_id = b.material_id
    WHERE b.outlet_id = ${outletId}
    GROUP BY b.outlet_id, b.material_id
    HAVING b.quantity <> COALESCE(SUM(m.quantity), 0) OR b.value <> COALESCE(SUM(m.value), 0)`);
  return rows;
}

export type StockPeriod = { start: SQL; end: SQL };
/** From the first moment of `from` to the last moment of `to`, in the restaurant's own time. */
export const stockPeriod = (timeZone: string, from: string, to: string): StockPeriod => ({
  start: sql`(${from}::date::timestamp AT TIME ZONE ${timeZone})`,
  end: sql`((${to}::date + 1)::timestamp AT TIME ZONE ${timeZone})`,
});

/**
 * Expected use against actual use, per material. Expected use comes from the
 * recipes of what was sold; actual use is what really left the shelf. The gap
 * beyond recorded waste is only as true as the last stock count.
 */
export async function getStockReport(outletId: string, { start, end }: StockPeriod) {
  const inPeriod = sql`${stockMovements.createdAt} >= ${start}`;
  const total = (column: typeof stockMovements.quantity | typeof stockMovements.value, condition: SQL) =>
    sql<string>`COALESCE(SUM(${column}) FILTER (WHERE ${condition}), 0)`;
  const group = (condition: SQL) => ({
    quantity: total(stockMovements.quantity, condition),
    value: total(stockMovements.value, condition),
  });
  const kind = (...kinds: Kind[]) => sql`${inPeriod} AND ${inArray(stockMovements.kind, kinds)}`;
  const rows = await db
    .select({
      id: materials.id,
      name: materials.name,
      unit: materials.unit,
      category: materials.category,
      start: group(sql`${stockMovements.createdAt} < ${start}`),
      bought: group(kind("opening", "purchase", "purchase_reversal")),
      moved: group(kind("transfer_in", "transfer_out", "used", "made")),
      expected: group(kind("sale")),
      waste: group(kind("waste")),
      counted: group(kind("count")),
      cost: group(kind("cost")),
      end: group(sql`TRUE`),
      lastCount: sql<string | null>`(SELECT MAX(c.decided_at) FROM stock_counts c JOIN stock_count_lines l ON l.count_id = c.id
        WHERE c.outlet_id = ${outletId} AND c.status = 'approved' AND l.material_id = ${materials.id}
          AND c.decided_at >= ${start} AND c.decided_at < ${end})`,
    })
    .from(stockMovements)
    .innerJoin(materials, eq(materials.id, stockMovements.materialId))
    .where(and(eq(stockMovements.outletId, outletId), lt(stockMovements.createdAt, end)))
    .groupBy(materials.id)
    .orderBy(asc(materials.name));

  const numbers = (g: { quantity: string; value: string }, sign = 1) => ({
    quantity: (sign * to4(g.quantity)) / 10_000 + 0,
    value: (sign * to4(g.value)) / 10_000 + 0,
  });
  const add = (...all: { quantity: number; value: number }[]) => ({
    quantity: all.reduce((sum, n) => sum + to4(n.quantity), 0) / 10_000,
    value: all.reduce((sum, n) => sum + to4(n.value), 0) / 10_000,
  });
  return rows.map((row) => {
    const expected = numbers(row.expected, -1);
    const waste = numbers(row.waste, -1);
    // More used than explained is positive: a loss.
    const unexplained = numbers(row.counted, -1);
    return {
      id: row.id,
      name: row.name,
      unit: row.unit,
      category: row.category,
      start: numbers(row.start),
      bought: numbers(row.bought),
      /** Sent to or got from other outlets, used in batches or made in them. */
      moved: numbers(row.moved),
      expected,
      waste,
      unexplained,
      actual: add(expected, waste, unexplained),
      priceCorrection: Number(row.cost.value),
      end: numbers(row.end),
      counted: row.lastCount !== null,
    };
  });
}
export type StockReportRow = Awaited<ReturnType<typeof getStockReport>>[number];
