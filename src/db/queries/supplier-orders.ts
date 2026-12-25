import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  materials,
  outlets,
  purchaseOrderLines,
  purchaseOrders,
  supplierConnections,
  supplierOrganizations,
  supplierPrivatePrices,
  supplierProductLinks,
  supplierProducts,
  tenants,
  users,
} from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { queueEmail } from "@/db/queries/emails";
import type { PurchaseOrder } from "@/db/queries/purchases";
import { findOpenConnection, lockConnection } from "@/db/queries/supplier-connections";
import { getBalances } from "@/db/queries/supplier-money";
import type { SupplierActor } from "@/db/queries/supplier-organizations";
import type { Actor, Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { formatCurrency } from "@/lib/format";
import { siteUrl } from "@/lib/mail";
import { fromPaise, toPaise } from "@/lib/money";
import { lineAmount } from "@/lib/stock";
import { canAnswer } from "@/lib/supplier";

// ============ Telling the other side ============

export async function mailSupplier(tx: Tx, connectionId: string, order: PurchaseOrder, subject: string, text: string) {
  const [to] = await tx
    .select({ id: supplierOrganizations.id, email: supplierOrganizations.email, restaurant: tenants.name })
    .from(supplierConnections)
    .innerJoin(supplierOrganizations, eq(supplierOrganizations.id, supplierConnections.organizationId))
    .innerJoin(tenants, eq(tenants.id, supplierConnections.tenantId))
    .where(eq(supplierConnections.id, connectionId));
  await queueEmail(tx, {
    to: to.email,
    subject: `${to.restaurant}: ${subject}`,
    body: `${text}\n\nOpen the order:\n${siteUrl(`/supplier/${to.id}/orders/${order.id}`)}`,
  });
}

/** Goes to the people who wrote and approved the order. */
export async function mailRestaurant(tx: Tx, order: PurchaseOrder, subject: string, text: string) {
  const ids = [...new Set([order.createdBy, order.approvedBy].filter((id) => id !== null))];
  if (ids.length === 0) return;
  const [tenant] = await tx.select({ slug: tenants.slug }).from(tenants).where(eq(tenants.id, order.tenantId));
  const people = await tx.select({ email: users.email }).from(users).where(inArray(users.id, ids));
  for (const { email } of people) {
    if (!email) continue;
    await queueEmail(tx, {
      to: email,
      subject,
      body: `${text}\n\nOpen the order:\n${siteUrl(`/${tenant.slug}/staff/purchases/orders/${order.id}`)}`,
    });
  }
}

// ============ From the restaurant ============

/** Called while an approved order is being sent. Returns what to store on it, or null when the supplier is not connected. */
export async function handToSupplier(tx: Tx, order: PurchaseOrder) {
  const found = await findOpenConnection(tx, order.tenantId, order.supplierId);
  if (!found) return null;
  const connectionId = found.connection.id;
  await tx
    .update(purchaseOrderLines)
    .set({ productId: supplierProductLinks.productId })
    .from(supplierProductLinks)
    .where(
      and(
        eq(purchaseOrderLines.orderId, order.id),
        eq(supplierProductLinks.connectionId, connectionId),
        eq(supplierProductLinks.materialId, purchaseOrderLines.materialId),
        eq(supplierProductLinks.unit, purchaseOrderLines.unit),
        eq(supplierProductLinks.unitSize, purchaseOrderLines.unitSize),
      ),
    );
  await mailSupplier(tx, connectionId, order, `new order ${order.number}`, `A new order for ₹${order.total} is waiting for your answer.`);
  return { connectionId, supplierStatus: "waiting" as const };
}

/**
 * The restaurant takes the supplier's offer. `answeredAt` is the offer that was
 * on the screen, so a newer one is never agreed to unseen. `limit` is the most
 * this person may approve when the order gets more expensive; undefined means no limit.
 */
export async function agreeToOffer(actor: Actor, orderId: string, answeredAt: string, limit?: number) {
  return db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(purchaseOrders)
      .where(
        and(eq(purchaseOrders.id, orderId), eq(purchaseOrders.tenantId, actor.tenantId), eq(purchaseOrders.outletId, actor.outletId)),
      )
      .for("update");
    if (!order) throw new AppError("This purchase order was not found at this outlet");
    if (order.status !== "sent" || order.supplierStatus !== "changed") throw new AppError("There is no change to agree to any more");
    if (order.answeredAt?.toISOString() !== answeredAt) throw new AppError("The supplier changed the offer again. Please look at it once more");
    const lines = await tx.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.orderId, orderId));
    const total = lines.reduce((sum, l) => sum + lineAmount(l.offeredQuantity ?? l.quantity, l.offeredPrice ?? l.price), 0);
    if (total > toPaise(order.total) && limit !== undefined && total > toPaise(limit)) {
      throw new AppError(
        limit > 0
          ? `The order now costs ₹${fromPaise(total)}. You can approve up to ₹${limit}, so ask the owner to agree`
          : "The order gets more expensive, so a manager or owner has to agree",
      );
    }
    for (const line of lines.filter((l) => l.offeredQuantity !== null)) {
      await tx
        .update(purchaseOrderLines)
        .set({
          quantity: line.offeredQuantity!,
          price: line.offeredPrice!,
          requestedQuantity: line.requestedQuantity ?? line.quantity,
          requestedPrice: line.requestedPrice ?? line.price,
          offeredQuantity: null,
          offeredPrice: null,
        })
        .where(eq(purchaseOrderLines.id, line.id));
    }
    const [saved] = await tx
      .update(purchaseOrders)
      .set({ supplierStatus: "accepted", total: fromPaise(total), updatedAt: new Date() })
      .where(eq(purchaseOrders.id, orderId))
      .returning();
    await mailSupplier(tx, order.connectionId!, saved, `agreed to your change of ${order.number}`, `Your change was accepted. The order is now ₹${saved.total}. You can prepare the goods.`);
    await logAudit(tx, actor, "purchase.agree", `Agreed to the supplier's change of ${order.number}: ₹${order.total} is now ₹${saved.total}`);
  });
}

// ============ From the supplier ============

/** Locks an order that was sent to this supplier. Always taken before the locks of deliveries and connections. */
export async function lockSupplierOrder(tx: Tx, actor: SupplierActor, orderId: string) {
  const [row] = await tx
    .select({ order: purchaseOrders })
    .from(purchaseOrders)
    .innerJoin(supplierConnections, eq(supplierConnections.id, purchaseOrders.connectionId))
    .where(and(eq(purchaseOrders.id, orderId), eq(supplierConnections.organizationId, actor.organizationId)))
    .for("update", { of: purchaseOrders });
  if (!row) throw new AppError("This order was not found");
  return row.order;
}

async function requireAnswerable(tx: Tx, order: PurchaseOrder) {
  if (!canAnswer(order)) throw new AppError(order.status === "cancelled" ? "This order was cancelled" : "This order can no longer be changed");
  const { rows } = await tx.execute(
    sql`SELECT 1 FROM supplier_deliveries WHERE purchase_order_id = ${order.id} AND status <> 'cancelled' LIMIT 1`,
  );
  if (rows.length > 0) throw new AppError("Goods are already packed for this order. Cancel the delivery first");
}

export type AnswerInput = {
  lines: { id: string; quantity: number; price: number }[];
  promisedOn: string | null;
  note: string | null;
  /** The supplier knows it goes over the credit limit and wants it anyway. */
  overLimit?: boolean;
};

/** Accepts an order as it is, or offers something else for the restaurant to agree to. */
export async function answerOrder(actor: SupplierActor, orderId: string, input: AnswerInput) {
  return db.transaction(async (tx) => {
    const order = await lockSupplierOrder(tx, actor, orderId);
    await requireAnswerable(tx, order);
    const lines = await tx.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.orderId, orderId));
    const offers = lines.map((line) => {
      const offer = input.lines.find((l) => l.id === line.id);
      if (!offer) throw new AppError("The order has changed. Load the page again");
      const quantity = offer.quantity.toFixed(3);
      const price = offer.price.toFixed(2);
      return { line, quantity, price, changed: quantity !== line.quantity || price !== line.price };
    });
    if (offers.every((o) => Number(o.quantity) === 0)) throw new AppError("Nothing is left to deliver. Reject the order instead");
    const total = offers.reduce((sum, o) => sum + lineAmount(o.quantity, o.price), 0);
    const connection = await lockConnection(tx, actor, order.connectionId!);
    if (connection.creditLimit !== null && !input.overLimit) {
      const [{ used }] = await getBalances(tx, [connection.id], order.id);
      const over = used + total - toPaise(connection.creditLimit);
      if (over > 0) {
        throw new AppError(`This goes ${formatCurrency(fromPaise(over))} over the credit limit of ${formatCurrency(connection.creditLimit)}. Tick "Accept anyway" if you agree`);
      }
    }
    const changed = offers.some((o) => o.changed);
    for (const { line, quantity, price, changed: lineChanged } of offers) {
      await tx
        .update(purchaseOrderLines)
        .set({ offeredQuantity: lineChanged ? quantity : null, offeredPrice: lineChanged ? price : null })
        .where(eq(purchaseOrderLines.id, line.id));
    }
    const [saved] = await tx
      .update(purchaseOrders)
      .set({
        supplierStatus: changed ? "changed" : "accepted",
        supplierNote: input.note,
        promisedOn: input.promisedOn,
        answeredBy: actor.userId,
        answeredAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(purchaseOrders.id, orderId))
      .returning();
    const name = await companyName(tx, actor);
    await mailRestaurant(
      tx,
      saved,
      changed ? `${name} wants to change order ${order.number}` : `${name} accepted order ${order.number}`,
      changed
        ? `${name} offers a change: ₹${order.total} would become ₹${fromPaise(total)}. Please agree, or cancel the order.`
        : `${name} accepted your order for ₹${order.total}.`,
    );
    await logAudit(
      tx,
      { tenantId: order.tenantId, outletId: order.outletId, userId: null },
      changed ? "purchase.offer" : "purchase.accepted",
      changed ? `${name} offered a change of ${order.number}: ₹${fromPaise(total)}` : `${name} accepted ${order.number}`,
    );
    return saved;
  });
}

export async function rejectOrder(actor: SupplierActor, orderId: string, reason: string) {
  return db.transaction(async (tx) => {
    const order = await lockSupplierOrder(tx, actor, orderId);
    await requireAnswerable(tx, order);
    const name = await companyName(tx, actor);
    await tx
      .update(purchaseOrders)
      .set({
        status: "cancelled",
        supplierStatus: "rejected",
        supplierNote: reason,
        closeReason: `${name} rejected it: ${reason}`,
        answeredBy: actor.userId,
        answeredAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(purchaseOrders.id, orderId));
    await mailRestaurant(tx, order, `${name} rejected order ${order.number}`, `${name} cannot deliver this order: ${reason}`);
    await logAudit(
      tx,
      { tenantId: order.tenantId, outletId: order.outletId, userId: null },
      "purchase.rejected",
      `${name} rejected ${order.number}: ${reason}`,
    );
  });
}

export async function companyName(tx: Tx, actor: SupplierActor) {
  const [row] = await tx
    .select({ name: supplierOrganizations.name })
    .from(supplierOrganizations)
    .where(eq(supplierOrganizations.id, actor.organizationId));
  return row.name;
}

// ============ Reading, for the supplier ============

const orderRow = {
  order: purchaseOrders,
  restaurant: tenants.name,
  outlet: { name: outlets.name, address: outlets.address, phone: outlets.phone, gstin: outlets.gstin },
};

export async function getSupplierOrders(organizationId: string, opts: { connectionId?: string; open?: boolean; limit?: number } = {}) {
  return db
    .select(orderRow)
    .from(purchaseOrders)
    .innerJoin(supplierConnections, eq(supplierConnections.id, purchaseOrders.connectionId))
    .innerJoin(tenants, eq(tenants.id, purchaseOrders.tenantId))
    .innerJoin(outlets, eq(outlets.id, purchaseOrders.outletId))
    .where(
      and(
        eq(supplierConnections.organizationId, organizationId),
        opts.connectionId ? eq(purchaseOrders.connectionId, opts.connectionId) : undefined,
        opts.open ? inArray(purchaseOrders.status, ["sent", "partly_received"]) : undefined,
      ),
    )
    .orderBy(desc(purchaseOrders.sentAt))
    .limit(opts.limit ?? 100);
}

export async function getSupplierOrder(organizationId: string, orderId: string) {
  const [row] = await db
    .select({ ...orderRow, connection: supplierConnections, answeredByName: users.name })
    .from(purchaseOrders)
    .innerJoin(supplierConnections, eq(supplierConnections.id, purchaseOrders.connectionId))
    .innerJoin(tenants, eq(tenants.id, purchaseOrders.tenantId))
    .innerJoin(outlets, eq(outlets.id, purchaseOrders.outletId))
    .leftJoin(users, eq(users.id, purchaseOrders.answeredBy))
    .where(and(eq(purchaseOrders.id, orderId), eq(supplierConnections.organizationId, organizationId)));
  if (!row) return null;
  const lines = await db
    .select({
      line: purchaseOrderLines,
      // Without a linked product, the restaurant's own word is all there is.
      name: sql<string>`COALESCE(${supplierProducts.name}, ${materials.name})`,
      stockUnit: materials.unit,
      code: supplierProducts.code,
      gstRate: supplierProducts.gstRate,
      ownPrice: sql<string | null>`COALESCE(${supplierPrivatePrices.price}, ${supplierProducts.price})`,
    })
    .from(purchaseOrderLines)
    .innerJoin(materials, eq(materials.id, purchaseOrderLines.materialId))
    .leftJoin(supplierProducts, eq(supplierProducts.id, purchaseOrderLines.productId))
    .leftJoin(
      supplierPrivatePrices,
      and(eq(supplierPrivatePrices.productId, purchaseOrderLines.productId), eq(supplierPrivatePrices.connectionId, row.connection.id)),
    )
    .where(eq(purchaseOrderLines.orderId, orderId))
    .orderBy(asc(purchaseOrderLines.sortOrder));
  return { ...row, lines };
}
