import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  goodsReceiptLines,
  goodsReceipts,
  materials,
  outlets,
  purchaseOrderLines,
  purchaseOrders,
  supplierMaterials,
  suppliers,
  users,
} from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { getMaterialUnits } from "@/db/queries/materials";
import { getLinkedPrices } from "@/db/queries/supplier-connections";
import { closeDelivery, getOpenDeliveries, noteUnannounced, reopenDelivery, stopDeliveries } from "@/db/queries/supplier-deliveries";
import { handToSupplier } from "@/db/queries/supplier-orders";
import { applyStock, takeBackReceipt, type StockPeriod } from "@/db/queries/stock";
import { businessDate, financialYear, lockRequest, nextNumber, type Actor, type Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { fromPaise, toPaise } from "@/lib/money";
import { from4, lineAmount, to4 } from "@/lib/stock";

export type Supplier = typeof suppliers.$inferSelect;
export type PurchaseOrder = typeof purchaseOrders.$inferSelect;
export type SupplierInput = Pick<
  Supplier,
  "name" | "contactName" | "phone" | "email" | "address" | "gstin" | "paymentDays" | "isActive"
>;

async function findUnits(tx: Pick<Tx, "select">, tenantId: string, lines: { materialId: string; unit: string }[]) {
  const known = await getMaterialUnits(tx, tenantId, [...new Set(lines.map((l) => l.materialId))]);
  return lines.map((line) => {
    const material = known.find((m) => m.id === line.materialId);
    if (!material) throw new AppError("A material was not found");
    const unit = material.units.find((u) => u.name === line.unit);
    if (!unit) throw new AppError(`Choose a unit for ${material.name}`);
    return { name: material.name, unitSize: from4(to4(unit.size)) };
  });
}

// ============ Suppliers ============

export async function getSuppliers(tenantId: string, opts: { onlyActive?: boolean } = {}) {
  return db
    .select()
    .from(suppliers)
    .where(and(eq(suppliers.tenantId, tenantId), opts.onlyActive ? eq(suppliers.isActive, true) : undefined))
    .orderBy(asc(suppliers.name));
}

export async function getSupplier(tenantId: string, supplierId: string) {
  const [supplier] = await db
    .select()
    .from(suppliers)
    .where(and(eq(suppliers.id, supplierId), eq(suppliers.tenantId, tenantId)));
  if (!supplier) return null;
  const items = await db
    .select({ line: supplierMaterials, material: materials.name })
    .from(supplierMaterials)
    .innerJoin(materials, eq(materials.id, supplierMaterials.materialId))
    .where(eq(supplierMaterials.supplierId, supplierId))
    .orderBy(asc(materials.name));
  return { supplier, items };
}

/** Latest price of each material from each supplier, to fill in purchase forms. A connected supplier's own price comes first. */
export async function getSupplierPrices(tenantId: string) {
  const linked = await getLinkedPrices(tenantId);
  const kept = await db
    .select({
      supplierId: supplierMaterials.supplierId,
      materialId: supplierMaterials.materialId,
      unit: supplierMaterials.unit,
      unitSize: supplierMaterials.unitSize,
      price: supplierMaterials.price,
    })
    .from(supplierMaterials)
    .innerJoin(suppliers, eq(suppliers.id, supplierMaterials.supplierId))
    .where(eq(suppliers.tenantId, tenantId));
  return [...linked, ...kept.filter((k) => !linked.some((l) => l.supplierId === k.supplierId && l.materialId === k.materialId))];
}

export async function saveSupplier(
  actor: Actor,
  supplierId: string | null,
  data: SupplierInput,
  prices: { materialId: string; unit: string; price: number }[],
) {
  return db.transaction(async (tx) => {
    const [clash] = await tx
      .select({ id: suppliers.id })
      .from(suppliers)
      .where(
        and(
          eq(suppliers.tenantId, actor.tenantId),
          supplierId ? ne(suppliers.id, supplierId) : undefined,
          sql`lower(${suppliers.name}) = lower(${data.name})`,
        ),
      );
    if (clash) throw new AppError("Another supplier has this name");
    const [saved] = supplierId
      ? await tx
          .update(suppliers)
          .set({ ...data, updatedAt: new Date() })
          .where(and(eq(suppliers.id, supplierId), eq(suppliers.tenantId, actor.tenantId)))
          .returning()
      : await tx.insert(suppliers).values({ ...data, tenantId: actor.tenantId }).returning();
    if (!saved) throw new AppError("This supplier was not found");

    const units = await findUnits(tx, actor.tenantId, prices);
    await tx.delete(supplierMaterials).where(eq(supplierMaterials.supplierId, saved.id));
    if (prices.length > 0) {
      await tx.insert(supplierMaterials).values(
        prices.map((p, i) => ({
          supplierId: saved.id,
          materialId: p.materialId,
          unit: p.unit,
          unitSize: units[i].unitSize,
          price: p.price.toFixed(2),
        })),
      );
    }
    await logAudit(tx, actor, "supplier.save", `${supplierId ? "Changed" : "Added"} supplier ${saved.name}`);
    return saved;
  });
}

async function requireSupplier(tx: Tx, tenantId: string, supplierId: string) {
  const [supplier] = await tx
    .select()
    .from(suppliers)
    .where(and(eq(suppliers.id, supplierId), eq(suppliers.tenantId, tenantId)));
  if (!supplier) throw new AppError("This supplier was not found");
  if (!supplier.isActive) throw new AppError(`${supplier.name} is not active`);
  return supplier;
}

// ============ Purchase orders ============

async function documentNumber(tx: Tx, outletId: string, kind: "order" | "receipt", timeZone: string) {
  const [outlet] = await tx.select({ prefix: outlets.billPrefix }).from(outlets).where(eq(outlets.id, outletId));
  const year = financialYear(businessDate(timeZone));
  const number = await nextNumber(tx, outletId, kind, year);
  return `${outlet.prefix}-${kind === "order" ? "PO" : "GR"}/${year}/${String(number).padStart(4, "0")}`;
}

/** Changes to one purchase order happen one after another. Taken before any counter or stock lock. */
async function lockPurchaseOrder(tx: Tx, actor: Actor, orderId: string) {
  const [order] = await tx
    .select()
    .from(purchaseOrders)
    .where(
      and(
        eq(purchaseOrders.id, orderId),
        eq(purchaseOrders.tenantId, actor.tenantId),
        eq(purchaseOrders.outletId, actor.outletId),
      ),
    )
    .for("update");
  if (!order) throw new AppError("This purchase order was not found at this outlet");
  return order;
}

export type PurchaseOrderInput = {
  supplierId: string;
  expectedOn?: string | null;
  note?: string | null;
  lines: { materialId: string; unit: string; quantity: number; price: number }[];
  requestKey?: string;
};

/** Writes a draft, or changes it while it is still a draft. */
export async function savePurchaseOrder(
  timeZone: string,
  actor: Actor,
  orderId: string | null,
  input: PurchaseOrderInput,
): Promise<PurchaseOrder> {
  return db.transaction(async (tx) => {
    if (orderId) {
      const order = await lockPurchaseOrder(tx, actor, orderId);
      if (order.status !== "draft") throw new AppError("Only a draft can be changed");
    } else {
      await lockRequest(tx, actor.tenantId, input.requestKey);
      if (input.requestKey) {
        const [existing] = await tx
          .select()
          .from(purchaseOrders)
          .where(and(eq(purchaseOrders.tenantId, actor.tenantId), eq(purchaseOrders.requestKey, input.requestKey)));
        if (existing) return existing;
      }
    }
    await requireSupplier(tx, actor.tenantId, input.supplierId);
    const units = await findUnits(tx, actor.tenantId, input.lines);
    const values = {
      supplierId: input.supplierId,
      expectedOn: input.expectedOn || null,
      note: input.note || null,
      total: fromPaise(input.lines.reduce((sum, l) => sum + lineAmount(l.quantity, l.price), 0)),
    };
    const [saved] = orderId
      ? await tx
          .update(purchaseOrders)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(purchaseOrders.id, orderId))
          .returning()
      : await tx
          .insert(purchaseOrders)
          .values({
            ...values,
            tenantId: actor.tenantId,
            outletId: actor.outletId,
            number: await documentNumber(tx, actor.outletId, "order", timeZone),
            createdBy: actor.userId,
            requestKey: input.requestKey,
          })
          .returning();
    await tx.delete(purchaseOrderLines).where(eq(purchaseOrderLines.orderId, saved.id));
    await tx.insert(purchaseOrderLines).values(
      input.lines.map((line, sortOrder) => ({
        orderId: saved.id,
        materialId: line.materialId,
        unit: line.unit,
        unitSize: units[sortOrder].unitSize,
        quantity: line.quantity.toFixed(3),
        price: line.price.toFixed(2),
        sortOrder,
      })),
    );
    if (!orderId) await logAudit(tx, actor, "purchase.draft", `Wrote purchase order ${saved.number} for ₹${saved.total}`);
    return saved;
  });
}

/** `limit` is the most this person may approve, in rupees; undefined means no limit. */
export async function approvePurchaseOrder(actor: Actor, orderId: string, limit?: number) {
  return db.transaction(async (tx) => {
    const order = await lockPurchaseOrder(tx, actor, orderId);
    if (order.status !== "draft") throw new AppError("This order is not a draft any more");
    if (limit !== undefined && toPaise(order.total) > toPaise(limit)) {
      throw new AppError(`You can approve up to ₹${limit}. Ask the owner to approve this order`);
    }
    await tx
      .update(purchaseOrders)
      .set({ status: "approved", approvedBy: actor.userId, approvedAt: new Date(), updatedAt: new Date() })
      .where(eq(purchaseOrders.id, orderId));
    await logAudit(tx, actor, "purchase.approve", `Approved purchase order ${order.number} for ₹${order.total}`);
  });
}

/** A connected supplier gets the order at once; for others this only notes that a person sent it. */
export async function markPurchaseOrderSent(actor: Actor, orderId: string) {
  return db.transaction(async (tx) => {
    const order = await lockPurchaseOrder(tx, actor, orderId);
    if (order.status !== "approved") throw new AppError("Only an approved order can be sent");
    const handed = await handToSupplier(tx, order);
    await tx
      .update(purchaseOrders)
      .set({ status: "sent", sentAt: new Date(), updatedAt: new Date(), ...handed })
      .where(eq(purchaseOrders.id, orderId));
    if (handed) await logAudit(tx, actor, "purchase.send", `Sent purchase order ${order.number} to the supplier`);
  });
}

/** Cancels an order nothing has arrived for, or closes a partly received one when the rest will not come. */
export async function endPurchaseOrder(actor: Actor, orderId: string, reason: string) {
  return db.transaction(async (tx) => {
    const order = await lockPurchaseOrder(tx, actor, orderId);
    if (order.status === "received" || order.status === "cancelled") throw new AppError("This order is already closed");
    const status = order.status === "partly_received" ? "received" : "cancelled";
    if (order.connectionId) await stopDeliveries(tx, order, reason);
    await tx
      .update(purchaseOrders)
      .set({ status, closeReason: reason, updatedAt: new Date() })
      .where(eq(purchaseOrders.id, orderId));
    await logAudit(
      tx,
      actor,
      "purchase.end",
      `${status === "cancelled" ? "Cancelled" : "Closed"} purchase order ${order.number}: ${reason}`,
    );
  });
}

// ============ Goods received ============

export type ReceiptInput = {
  purchaseOrderId?: string;
  /** The connected supplier's delivery these goods came with. */
  deliveryId?: string;
  supplierId?: string;
  supplierBillNumber?: string | null;
  note?: string | null;
  lines: {
    materialId: string;
    unit: string;
    quantity: number;
    rejectedQuantity?: number;
    /** Left out for a connected supplier: there the agreed price counts. */
    price?: number;
    batch?: string | null;
    expiresOn?: string | null;
  }[];
  requestKey?: string;
};

/** Brings the order's received amounts and status back in line with its receipts. */
async function refreshPurchaseOrder(tx: Tx, order: PurchaseOrder) {
  const received = await tx
    .select({ materialId: goodsReceiptLines.materialId, quantity: sql<string>`SUM(${goodsReceiptLines.quantity})` })
    .from(goodsReceiptLines)
    .innerJoin(goodsReceipts, eq(goodsReceipts.id, goodsReceiptLines.receiptId))
    .where(and(eq(goodsReceipts.purchaseOrderId, order.id), isNull(goodsReceipts.reversedAt)))
    .groupBy(goodsReceiptLines.materialId);
  const lines = await tx.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.orderId, order.id));
  let complete = true;
  for (const line of lines) {
    const quantity = received.find((r) => r.materialId === line.materialId)?.quantity ?? "0";
    if (Number(quantity) < Number(line.quantity)) complete = false;
    await tx.update(purchaseOrderLines).set({ receivedQuantity: quantity }).where(eq(purchaseOrderLines.id, line.id));
  }
  const some = received.some((r) => Number(r.quantity) > 0);
  const status = complete ? "received" : some ? "partly_received" : order.sentAt ? "sent" : "approved";
  await tx
    .update(purchaseOrders)
    .set({ status, closeReason: null, updatedAt: new Date() })
    .where(eq(purchaseOrders.id, order.id));
}

/** Goods arriving for a purchase order, or bought directly. Only accepted goods enter stock. */
export async function receiveGoods(timeZone: string, actor: Actor, input: ReceiptInput) {
  return db.transaction(async (tx) => {
    await lockRequest(tx, actor.tenantId, input.requestKey);
    if (input.requestKey) {
      const [existing] = await tx
        .select()
        .from(goodsReceipts)
        .where(and(eq(goodsReceipts.tenantId, actor.tenantId), eq(goodsReceipts.requestKey, input.requestKey)));
      if (existing) return existing;
    }
    const order = input.purchaseOrderId ? await lockPurchaseOrder(tx, actor, input.purchaseOrderId) : null;
    if (order && !["approved", "sent", "partly_received"].includes(order.status)) {
      throw new AppError(order.status === "draft" ? "Approve the order first" : "This order is already closed");
    }
    const arrived = input.lines.filter((l) => l.quantity > 0 || (l.rejectedQuantity ?? 0) > 0);
    if (arrived.length === 0) throw new AppError("Enter what arrived");
    if (new Set(arrived.map((l) => l.materialId)).size !== arrived.length && order) throw new AppError("A material is in the list twice");
    if (input.deliveryId && !order?.connectionId) throw new AppError("This delivery was not found");
    if (order?.connectionId && !input.deliveryId) {
      if (order.supplierStatus === "changed") throw new AppError("Answer the supplier's change first");
      const [open] = await getOpenDeliveries(tx, order.id);
      if (open) throw new AppError(`Delivery ${open.number} is still open. Receive the goods with it`);
    }

    let prices: number[] = [];
    let sizes: string[];
    let supplierId = input.supplierId || null;
    if (order) {
      supplierId = order.supplierId;
      const ordered = await tx.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.orderId, order.id));
      const matches = arrived.map((line) => {
        const match = ordered.find((o) => o.materialId === line.materialId && o.unit === line.unit);
        if (!match) throw new AppError("Only materials on this order can be received here");
        return match;
      });
      sizes = matches.map((m) => m.unitSize);
      if (order.connectionId) prices = matches.map((m) => Number(m.price));
    } else {
      if (supplierId) await requireSupplier(tx, actor.tenantId, supplierId);
      sizes = (await findUnits(tx, actor.tenantId, arrived)).map((u) => u.unitSize);
    }
    const lines = arrived.map((line, i) => {
      const price = prices[i] ?? line.price;
      if (price === undefined) throw new AppError("Enter a price for every material");
      return { ...line, price };
    });

    if (lines.some((l, i) => l.quantity > 0 && Math.round(to4(l.quantity) * Number(sizes[i])) === 0)) {
      throw new AppError("A quantity is too small to keep in stock");
    }
    const amounts = lines.map((l) => lineAmount(l.quantity, l.price));
    let deliveryId: string | undefined;
    if (order?.connectionId) {
      deliveryId = input.deliveryId ? await closeDelivery(tx, order, input.deliveryId, lines) : await noteUnannounced(tx, order, lines);
      // Bringing the goods is an answer too.
      if (order.supplierStatus === "waiting") {
        await tx.update(purchaseOrders).set({ supplierStatus: "accepted" }).where(eq(purchaseOrders.id, order.id));
      }
    }
    const [receipt] = await tx
      .insert(goodsReceipts)
      .values({
        tenantId: actor.tenantId,
        outletId: actor.outletId,
        supplierId,
        purchaseOrderId: order?.id,
        deliveryId,
        number: await documentNumber(tx, actor.outletId, "receipt", timeZone),
        supplierBillNumber: input.supplierBillNumber || null,
        note: input.note || null,
        total: fromPaise(amounts.reduce((sum, a) => sum + a, 0)),
        receivedBy: actor.userId,
        requestKey: input.requestKey,
      })
      .returning();
    const saved = await tx
      .insert(goodsReceiptLines)
      .values(
        lines.map((line, i) => ({
          receiptId: receipt.id,
          materialId: line.materialId,
          unit: line.unit,
          unitSize: sizes[i],
          quantity: line.quantity.toFixed(3),
          rejectedQuantity: (line.rejectedQuantity ?? 0).toFixed(3),
          price: line.price.toFixed(2),
          amount: fromPaise(amounts[i]),
          batch: line.batch || null,
          expiresOn: line.expiresOn || null,
          sortOrder: i,
        })),
      )
      .returning();
    if (order) await refreshPurchaseOrder(tx, order);
    await applyStock(
      tx,
      actor,
      saved.map((line) => ({
        materialId: line.materialId,
        kind: "purchase",
        quantity: Math.round(to4(line.quantity) * Number(line.unitSize)),
        value: to4(line.amount),
        sourceKey: `receipt:${line.id}`,
        sourceId: receipt.id,
      })),
    );
    if (supplierId) {
      const latest = new Map(saved.filter((l) => Number(l.quantity) > 0).map((l) => [l.materialId, l]));
      for (const [materialId, line] of [...latest].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const price = { unit: line.unit, unitSize: line.unitSize, price: line.price, updatedAt: new Date() };
        await tx
          .insert(supplierMaterials)
          .values({ supplierId, materialId, ...price })
          .onConflictDoUpdate({ target: [supplierMaterials.supplierId, supplierMaterials.materialId], set: price });
      }
    }
    await logAudit(tx, actor, "purchase.receive", `Received goods ${receipt.number} for ₹${receipt.total}`);
    return receipt;
  });
}

/** Takes back a receipt entered wrongly: opposite ledger lines, and the purchase order waits for goods again. */
export async function undoReceipt(actor: Actor, receiptId: string, reason: string) {
  return db.transaction(async (tx) => {
    const mine = and(
      eq(goodsReceipts.id, receiptId),
      eq(goodsReceipts.tenantId, actor.tenantId),
      eq(goodsReceipts.outletId, actor.outletId),
    );
    const [found] = await tx.select().from(goodsReceipts).where(mine);
    if (!found) throw new AppError("This receipt was not found at this outlet");
    const order = found.purchaseOrderId ? await lockPurchaseOrder(tx, actor, found.purchaseOrderId) : null;
    const [receipt] = await tx.select().from(goodsReceipts).where(mine).for("update");
    if (receipt.reversedAt) throw new AppError("This receipt was already undone");
    await tx
      .update(goodsReceipts)
      .set({ reversedAt: new Date(), reversedBy: actor.userId, reverseReason: reason })
      .where(eq(goodsReceipts.id, receiptId));
    if (order) await refreshPurchaseOrder(tx, order);
    if (order && receipt.deliveryId) await reopenDelivery(tx, order, receipt.deliveryId, reason);
    await takeBackReceipt(tx, actor, receiptId, reason);
    await logAudit(tx, actor, "purchase.undo", `Undid receipt ${receipt.number} (₹${receipt.total}): ${reason}`);
  });
}

// ============ Reading ============

const creator = alias(users, "creator");
const approver = alias(users, "approver");

export async function getPurchaseOrders(outletId: string, opts: { supplierId?: string; limit?: number } = {}) {
  return db
    .select({ order: purchaseOrders, supplier: suppliers.name })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(and(eq(purchaseOrders.outletId, outletId), opts.supplierId ? eq(purchaseOrders.supplierId, opts.supplierId) : undefined))
    .orderBy(desc(purchaseOrders.createdAt))
    .limit(opts.limit ?? 50);
}

export async function getPurchaseOrder(outletId: string, orderId: string) {
  const [row] = await db
    .select({ order: purchaseOrders, supplier: suppliers, createdByName: creator.name, approvedByName: approver.name })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .leftJoin(creator, eq(creator.id, purchaseOrders.createdBy))
    .leftJoin(approver, eq(approver.id, purchaseOrders.approvedBy))
    .where(and(eq(purchaseOrders.id, orderId), eq(purchaseOrders.outletId, outletId)));
  if (!row) return null;
  const [lines, receipts] = await Promise.all([
    db
      .select({ line: purchaseOrderLines, material: materials.name, stockUnit: materials.unit })
      .from(purchaseOrderLines)
      .innerJoin(materials, eq(materials.id, purchaseOrderLines.materialId))
      .where(eq(purchaseOrderLines.orderId, orderId))
      .orderBy(asc(purchaseOrderLines.sortOrder)),
    db.select().from(goodsReceipts).where(eq(goodsReceipts.purchaseOrderId, orderId)).orderBy(asc(goodsReceipts.receivedAt)),
  ]);
  return { ...row, lines, receipts };
}

export async function getReceipts(outletId: string, opts: { supplierId?: string; limit?: number } = {}) {
  return db
    .select({ receipt: goodsReceipts, supplier: suppliers.name, receivedByName: users.name })
    .from(goodsReceipts)
    .leftJoin(suppliers, eq(suppliers.id, goodsReceipts.supplierId))
    .leftJoin(users, eq(users.id, goodsReceipts.receivedBy))
    .where(and(eq(goodsReceipts.outletId, outletId), opts.supplierId ? eq(goodsReceipts.supplierId, opts.supplierId) : undefined))
    .orderBy(desc(goodsReceipts.receivedAt))
    .limit(opts.limit ?? 50);
}

export async function getReceipt(outletId: string, receiptId: string) {
  const [row] = await db
    .select({
      receipt: goodsReceipts,
      supplier: suppliers.name,
      orderNumber: purchaseOrders.number,
      receivedByName: users.name,
    })
    .from(goodsReceipts)
    .leftJoin(suppliers, eq(suppliers.id, goodsReceipts.supplierId))
    .leftJoin(purchaseOrders, eq(purchaseOrders.id, goodsReceipts.purchaseOrderId))
    .leftJoin(users, eq(users.id, goodsReceipts.receivedBy))
    .where(and(eq(goodsReceipts.id, receiptId), eq(goodsReceipts.outletId, outletId)));
  if (!row) return null;
  const lines = await db
    .select({ line: goodsReceiptLines, material: materials.name, stockUnit: materials.unit })
    .from(goodsReceiptLines)
    .innerJoin(materials, eq(materials.id, goodsReceiptLines.materialId))
    .where(eq(goodsReceiptLines.receiptId, receiptId))
    .orderBy(asc(goodsReceiptLines.sortOrder));
  return { ...row, lines };
}

/** What was spent in a period, by supplier and by material. Undone receipts are left out. */
export async function getPurchaseReport(outletId: string, { start, end }: StockPeriod) {
  const where = and(
    eq(goodsReceipts.outletId, outletId),
    isNull(goodsReceipts.reversedAt),
    gte(goodsReceipts.receivedAt, start),
    lt(goodsReceipts.receivedAt, end),
  );
  const amount = sql<string>`SUM(${goodsReceiptLines.amount})`;
  const [bySupplier, byMaterial] = await Promise.all([
    db
      .select({
        id: suppliers.id,
        name: suppliers.name,
        receipts: sql<number>`COUNT(*)::int`,
        amount: sql<string>`SUM(${goodsReceipts.total})`,
      })
      .from(goodsReceipts)
      .leftJoin(suppliers, eq(suppliers.id, goodsReceipts.supplierId))
      .where(where)
      .groupBy(suppliers.id)
      .orderBy(desc(sql`SUM(${goodsReceipts.total})`)),
    db
      .select({
        id: materials.id,
        name: materials.name,
        unit: materials.unit,
        quantity: sql<string>`SUM(${goodsReceiptLines.quantity} * ${goodsReceiptLines.unitSize})`,
        amount,
      })
      .from(goodsReceiptLines)
      .innerJoin(goodsReceipts, eq(goodsReceipts.id, goodsReceiptLines.receiptId))
      .innerJoin(materials, eq(materials.id, goodsReceiptLines.materialId))
      .where(where)
      .groupBy(materials.id)
      .orderBy(desc(amount)),
  ]);
  return { bySupplier, byMaterial };
}

/** Orders waiting for someone: drafts to approve, and goods still to come. */
export async function countOpenPurchaseOrders(outletId: string) {
  const rows = await db
    .select({ status: purchaseOrders.status, n: sql<number>`COUNT(*)::int` })
    .from(purchaseOrders)
    .where(and(eq(purchaseOrders.outletId, outletId), inArray(purchaseOrders.status, ["draft", "approved", "sent", "partly_received"])))
    .groupBy(purchaseOrders.status);
  const drafts = rows.find((r) => r.status === "draft")?.n ?? 0;
  return { drafts, coming: rows.reduce((sum, r) => sum + r.n, 0) - drafts };
}
