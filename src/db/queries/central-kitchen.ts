import { and, asc, desc, eq, inArray, isNotNull, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { batches, batchLines, materials, outlets, stockBalances, stockMovements, stockTransferLines, stockTransfers, users } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { getMaterialUnits } from "@/db/queries/materials";
import type { RecipeLineInput } from "@/db/queries/recipes";
import { applyStock, lockLevels, recipeQuantity } from "@/db/queries/stock";
import { businessDate, financialYear, lockRequest, nextNumber, type Actor, type Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { formatQuantity, from4, relatedUnits, to4 } from "@/lib/stock";
import { isUuid } from "@/lib/utils";

// ============ Things the kitchen makes itself ============

/** Makes a material a prepared one, or an ordinary one again when `recipe` is null. */
export async function saveBatchRecipe(actor: Actor, materialId: string, recipe: { batchSize: number; lines: RecipeLineInput[] } | null) {
  return db.transaction(async (tx) => {
    await lockRequest(tx, actor.tenantId, `batch-recipe:${materialId}`);
    const known = await getMaterialUnits(tx, actor.tenantId, [materialId, ...(recipe?.lines.map((l) => l.materialId) ?? [])]);
    const output = known.find((m) => m.id === materialId);
    if (!output) throw new AppError("This material was not found");
    if (recipe) {
      if (to4(recipe.batchSize) < 1) throw new AppError("Enter how much one batch gives");
      if (recipe.lines.length === 0) throw new AppError("Add at least one material");
      for (const line of recipe.lines) {
        const material = known.find((m) => m.id === line.materialId);
        if (!material) throw new AppError("A material in the recipe was not found");
        if (material.id === materialId) throw new AppError(`${output.name} cannot be made from itself`);
        if (!relatedUnits(material.unit).some((u) => u.name === line.unit)) throw new AppError(`${material.name} cannot be measured in ${line.unit}`);
      }
    }
    await tx
      .update(materials)
      .set({ batchSize: recipe ? from4(to4(recipe.batchSize)) : null, updatedAt: new Date() })
      .where(eq(materials.id, materialId));
    await tx.delete(batchLines).where(eq(batchLines.outputId, materialId));
    if (recipe) {
      await tx.insert(batchLines).values(
        recipe.lines.map((line, sortOrder) => ({ ...line, quantity: line.quantity.toFixed(3), tenantId: actor.tenantId, outputId: materialId, sortOrder })),
      );
    }
    await logAudit(tx, actor, "batch.recipe", `${recipe ? "Changed" : "Removed"} the batch recipe of ${output.name}`);
  });
}

const readLines = (tx: Pick<Tx, "select">, outputIds: string[]) =>
  outputIds.length === 0
    ? Promise.resolve([])
    : tx
        .select({ line: batchLines, name: materials.name, stockUnit: materials.unit })
        .from(batchLines)
        .innerJoin(materials, eq(materials.id, batchLines.materialId))
        .where(inArray(batchLines.outputId, outputIds))
        .orderBy(asc(batchLines.sortOrder));

/** Everything the kitchen makes itself, with how much of it the outlet's materials are enough for. */
export async function getPrepared(tenantId: string, outletId: string) {
  const outputs = await db
    .select({ material: materials, quantity: stockBalances.quantity })
    .from(materials)
    .leftJoin(stockBalances, and(eq(stockBalances.materialId, materials.id), eq(stockBalances.outletId, outletId)))
    .where(and(eq(materials.tenantId, tenantId), eq(materials.isActive, true), isNotNull(materials.batchSize)))
    .orderBy(asc(materials.name));
  const lines = await readLines(db, outputs.map((o) => o.material.id));
  const inputs = [...new Set(lines.map((l) => l.line.materialId))];
  const levels = inputs.length
    ? await db.select().from(stockBalances).where(and(eq(stockBalances.outletId, outletId), inArray(stockBalances.materialId, inputs)))
    : [];
  return outputs.map(({ material, quantity }) => {
    const own = lines.filter((l) => l.line.outputId === material.id);
    return {
      material,
      batchSize: Number(material.batchSize),
      quantity: Number(quantity ?? 0),
      lines: own.map((l) => ({ ...l.line, name: l.name })),
      short: own
        .filter((l) => recipeQuantity(l.line, l.stockUnit) > to4(levels.find((s) => s.materialId === l.line.materialId)?.quantity ?? 0))
        .map((l) => l.name),
    };
  });
}

/** Cooks `quantity` (in the material's own unit). What it took leaves the stock, and its whole cost goes into what was made. */
export async function makeBatch(actor: Actor, input: { materialId: string; quantity: number; requestKey?: string }) {
  return db.transaction(async (tx) => {
    await lockRequest(tx, actor.tenantId, input.requestKey);
    if (input.requestKey) {
      const [done] = await tx.select().from(batches).where(and(eq(batches.tenantId, actor.tenantId), eq(batches.requestKey, input.requestKey)));
      if (done) return done;
    }
    const [output] = await tx.select().from(materials).where(and(eq(materials.id, input.materialId), eq(materials.tenantId, actor.tenantId)));
    const lines = output ? await readLines(tx, [output.id]) : [];
    if (!output?.batchSize || lines.length === 0) throw new AppError("This material has no batch recipe");
    const made = to4(input.quantity);
    const scale = made / to4(output.batchSize);
    const needs = lines.map((l) => ({ materialId: l.line.materialId, quantity: Math.round(recipeQuantity(l.line, l.stockUnit) * scale) }));
    if (made < 1 || needs.every((n) => n.quantity === 0)) throw new AppError("This quantity is too small");

    const id = crypto.randomUUID();
    // All at once, so that two batches can never wait for each other.
    await lockLevels(tx, actor.outletId, [output.id, ...needs.map((n) => n.materialId)]);
    const note = `${formatQuantity(input.quantity, output.unit)} of ${output.name}`;
    const source = { sourceKey: `batch:${id}`, sourceId: id, note };
    const used = await applyStock(tx, actor, needs.map((n) => ({ ...source, kind: "used", materialId: n.materialId, quantity: 0 - n.quantity })));
    const cost = used.reduce((sum, m) => sum - to4(m.value!), 0);
    await applyStock(tx, actor, [{ ...source, kind: "made", materialId: output.id, quantity: made, value: cost }]);
    const [batch] = await tx
      .insert(batches)
      .values({
        id, tenantId: actor.tenantId, outletId: actor.outletId, materialId: output.id,
        quantity: from4(made), cost: from4(cost), createdBy: actor.userId, requestKey: input.requestKey,
      })
      .returning();
    return batch;
  });
}

/** For a batch entered by mistake. Only while all of it is still there. */
export async function undoBatch(actor: Actor, batchId: string) {
  return db.transaction(async (tx) => {
    const [batch] = await tx
      .select()
      .from(batches)
      .where(and(eq(batches.id, batchId), eq(batches.outletId, actor.outletId), eq(batches.tenantId, actor.tenantId)))
      .for("update");
    if (!batch) throw new AppError("This batch was not found");
    if (batch.undoneAt) throw new AppError("This batch was already undone");
    const moves = await tx
      .select()
      .from(stockMovements)
      .where(and(eq(stockMovements.sourceId, batchId), inArray(stockMovements.kind, ["used", "made"])));
    const levels = await lockLevels(tx, actor.outletId, moves.map((m) => m.materialId));
    if (levels.get(batch.materialId)!.quantity < to4(batch.quantity)) {
      throw new AppError("Some of this batch was already used, so it cannot be undone. Use a stock count instead");
    }
    await applyStock(
      tx,
      actor,
      moves.map((m) => ({
        materialId: m.materialId,
        kind: m.kind as "used" | "made",
        quantity: 0 - to4(m.quantity),
        // The made goods leave at today's average; what was used comes back at what it cost.
        value: m.kind === "used" ? 0 - to4(m.value) : undefined,
        sourceKey: `undo:${m.sourceKey}`,
        sourceId: batchId,
        note: "Batch undone",
      })),
    );
    await tx.update(batches).set({ undoneAt: new Date() }).where(eq(batches.id, batchId));
    await logAudit(tx, actor, "batch.undo", `Undid a batch: ${moves[0].note}`);
  });
}

export async function getBatches(outletId: string, limit: number) {
  return db
    .select({ batch: batches, name: materials.name, unit: materials.unit, madeBy: users.name })
    .from(batches)
    .innerJoin(materials, eq(materials.id, batches.materialId))
    .leftJoin(users, eq(users.id, batches.createdBy))
    .where(eq(batches.outletId, outletId))
    .orderBy(desc(batches.createdAt))
    .limit(limit);
}

// ============ From one outlet to another ============

export type TransferInput = {
  toOutletId: string;
  lines: { materialId: string; unit: string; quantity: number }[];
  note: string | null;
  requestKey?: string;
};

/** The goods leave this outlet at once, with their value. */
export async function sendTransfer(timeZone: string, actor: Actor, input: TransferInput) {
  return db.transaction(async (tx) => {
    await lockRequest(tx, actor.tenantId, input.requestKey);
    if (input.requestKey) {
      const [done] = await tx.select().from(stockTransfers).where(and(eq(stockTransfers.tenantId, actor.tenantId), eq(stockTransfers.requestKey, input.requestKey)));
      if (done) return done;
    }
    const both = await tx
      .select()
      .from(outlets)
      .where(and(eq(outlets.tenantId, actor.tenantId), inArray(outlets.id, [actor.outletId, input.toOutletId])));
    const [from, to] = [both.find((o) => o.id === actor.outletId), both.find((o) => o.id === input.toOutletId)];
    if (!from || !to || from === to) throw new AppError("Choose another outlet");
    if (!to.isActive) throw new AppError(`${to.name} is not active`);
    const known = await getMaterialUnits(tx, actor.tenantId, input.lines.map((l) => l.materialId));
    const lines = input.lines.map((line) => {
      const material = known.find((m) => m.id === line.materialId);
      const unit = material?.units.find((u) => u.name === line.unit);
      if (!material || !unit) throw new AppError(material ? `Choose a unit for ${material.name}` : "A material was not found");
      const quantity = to4(line.quantity * unit.size);
      if (quantity < 1) throw new AppError(`The quantity of ${material.name} is too small`);
      return { materialId: material.id, quantity };
    });
    if (lines.length === 0) throw new AppError("Add at least one material");

    const year = financialYear(businessDate(timeZone));
    const number = `${from.billPrefix}-ST/${year}/${String(await nextNumber(tx, from.id, "transfer", year)).padStart(4, "0")}`;
    const [transfer] = await tx
      .insert(stockTransfers)
      .values({ tenantId: actor.tenantId, number, fromOutletId: from.id, toOutletId: to.id, note: input.note, sentBy: actor.userId, requestKey: input.requestKey })
      .returning();
    const moved = await applyStock(
      tx,
      actor,
      lines.map((l) => ({
        materialId: l.materialId, kind: "transfer_out", quantity: 0 - l.quantity, sourceKey: `transfer:${transfer.id}:out`, sourceId: transfer.id, note: `${number} to ${to.name}`,
      })),
    );
    await tx.insert(stockTransferLines).values(
      lines.map((l) => ({
        transferId: transfer.id,
        materialId: l.materialId,
        quantity: from4(l.quantity),
        value: from4(0 - to4(moved.find((m) => m.materialId === l.materialId)!.value!)),
      })),
    );
    await logAudit(tx, actor, "transfer.send", `Sent ${number} to ${to.name}`);
    return transfer;
  });
}

async function closeTransfer(tx: Tx, actor: Actor, transferId: string, status: "received" | "cancelled") {
  const [transfer] = await tx
    .select()
    .from(stockTransfers)
    .where(
      and(
        eq(stockTransfers.id, transferId),
        eq(stockTransfers.tenantId, actor.tenantId),
        // Only the outlet that gets the goods can receive them, and only the one that sent them can take them back.
        eq(status === "received" ? stockTransfers.toOutletId : stockTransfers.fromOutletId, actor.outletId),
      ),
    )
    .for("update");
  if (!transfer) throw new AppError("This transfer was not found");
  if (transfer.status !== "sent") throw new AppError(`This transfer was already ${transfer.status}`);
  await tx.update(stockTransfers).set({ status, closedAt: new Date(), closedBy: actor.userId }).where(eq(stockTransfers.id, transferId));
  const lines = await tx.select().from(stockTransferLines).where(eq(stockTransferLines.transferId, transferId));
  return { transfer, lines };
}

/** `received` holds the quantity that arrived per material, in its own unit. What is missing is booked as waste here. */
export async function receiveTransfer(actor: Actor, transferId: string, received: { materialId: string; quantity: number }[]) {
  return db.transaction(async (tx) => {
    const { transfer, lines } = await closeTransfer(tx, actor, transferId, "received");
    const names = await getMaterialUnits(tx, actor.tenantId, lines.map((l) => l.materialId));
    const arrived = lines.map((line) => {
      const name = names.find((n) => n.id === line.materialId)!.name;
      const typed = received.find((r) => r.materialId === line.materialId);
      if (!typed) throw new AppError(`Enter how much ${name} arrived`);
      const quantity = to4(typed.quantity);
      if (quantity > to4(line.quantity)) throw new AppError(`Only ${formatQuantity(line.quantity)} of ${name} was sent`);
      return { line, quantity, missing: to4(line.quantity) - quantity };
    });
    const source = { sourceId: transfer.id, note: transfer.number };
    await applyStock(
      tx,
      actor,
      arrived.flatMap(({ line, missing }) => {
        const value = to4(line.value);
        return [
          { ...source, materialId: line.materialId, kind: "transfer_in" as const, quantity: to4(line.quantity), value, sourceKey: `transfer:${transfer.id}:in` },
          { ...source, materialId: line.materialId, kind: "waste" as const, reason: "transit" as const, quantity: 0 - missing, sourceKey: `transfer:${transfer.id}:missing` },
        ];
      }),
    );
    for (const { line, quantity } of arrived) {
      await tx.update(stockTransferLines).set({ receivedQuantity: from4(quantity) }).where(eq(stockTransferLines.id, line.id));
    }
    await logAudit(tx, actor, "transfer.receive", `Received ${transfer.number}${arrived.some((a) => a.missing > 0) ? ", something was missing" : ""}`);
  });
}

export async function cancelTransfer(actor: Actor, transferId: string) {
  return db.transaction(async (tx) => {
    const { transfer, lines } = await closeTransfer(tx, actor, transferId, "cancelled");
    await applyStock(
      tx,
      actor,
      lines.map((l) => ({
        materialId: l.materialId, kind: "transfer_out", quantity: to4(l.quantity), value: to4(l.value),
        sourceKey: `transfer:${transfer.id}:back`, sourceId: transfer.id, note: `${transfer.number} cancelled`,
      })),
    );
    await logAudit(tx, actor, "transfer.cancel", `Cancelled ${transfer.number}`);
  });
}

const fromOutlet = alias(outlets, "from_outlet");
const toOutlet = alias(outlets, "to_outlet");
const sender = alias(users, "sender");
const closer = alias(users, "closer");
const readTransfers = () =>
  db
    .select({ transfer: stockTransfers, from: fromOutlet, to: toOutlet, sentBy: sender.name, closedBy: closer.name })
    .from(stockTransfers)
    .innerJoin(fromOutlet, eq(fromOutlet.id, stockTransfers.fromOutletId))
    .innerJoin(toOutlet, eq(toOutlet.id, stockTransfers.toOutletId))
    .leftJoin(sender, eq(sender.id, stockTransfers.sentBy))
    .leftJoin(closer, eq(closer.id, stockTransfers.closedBy))
    .$dynamic();
const touches = (outletId: string) => or(eq(stockTransfers.fromOutletId, outletId), eq(stockTransfers.toOutletId, outletId));

export const getTransfers = (outletId: string, limit: number) =>
  readTransfers().where(touches(outletId)).orderBy(desc(stockTransfers.sentAt)).limit(limit);

export async function getTransfer(outletId: string, transferId: string) {
  if (!isUuid(transferId)) return null;
  const [row] = await readTransfers().where(and(eq(stockTransfers.id, transferId), touches(outletId)));
  if (!row) return null;
  const lines = await db
    .select({ line: stockTransferLines, name: materials.name, unit: materials.unit })
    .from(stockTransferLines)
    .innerJoin(materials, eq(materials.id, stockTransferLines.materialId))
    .where(eq(stockTransferLines.transferId, transferId))
    .orderBy(asc(materials.name));
  return { ...row, lines };
}
