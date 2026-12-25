import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { deliveryAreas, memberships, orderItems, orders, outletMembers, users } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { notifyOrder } from "@/db/queries/messages";
import { lockOrder, recalculateOrder } from "@/db/queries/orders";
import type { Actor, Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { fromPaise, toPaise } from "@/lib/money";
import { OPEN_STATUSES } from "@/lib/order-status";
import { isUuid } from "@/lib/utils";

// ============ Areas ============

export const getDeliveryAreas = (outletId: string, opts: { onlyActive?: boolean } = {}) =>
  db
    .select()
    .from(deliveryAreas)
    .where(and(eq(deliveryAreas.outletId, outletId), opts.onlyActive ? eq(deliveryAreas.isActive, true) : undefined))
    .orderBy(asc(deliveryAreas.name));

export async function saveDeliveryArea(
  actor: Actor,
  areaId: string | null,
  data: { name: string; charge: number; minOrder: number; freeFrom: number | null; isActive: boolean },
) {
  await db.transaction(async (tx) => {
    const values = { ...data, charge: data.charge.toFixed(2), minOrder: data.minOrder.toFixed(2), freeFrom: data.freeFrom?.toFixed(2) ?? null };
    const [other] = await tx
      .select({ id: deliveryAreas.id })
      .from(deliveryAreas)
      .where(and(eq(deliveryAreas.outletId, actor.outletId), sql`lower(${deliveryAreas.name}) = lower(${data.name})`));
    if (other && other.id !== areaId) throw new AppError("This area is already in the list");
    if (areaId) {
      const [saved] = await tx
        .update(deliveryAreas)
        .set(values)
        .where(and(eq(deliveryAreas.id, areaId), eq(deliveryAreas.outletId, actor.outletId)))
        .returning();
      if (!saved) throw new AppError("This area was not found");
    } else {
      await tx.insert(deliveryAreas).values({ ...values, tenantId: actor.tenantId, outletId: actor.outletId });
    }
    await logAudit(tx, actor, "delivery.area", `Saved delivery area ${data.name}: ₹${values.charge}, from ₹${values.minOrder} of food`);
  });
}

// ============ Drivers and deliveries ============

/** Colleagues with the driver role who work at this outlet. */
export const getDrivers = (tenantId: string, outletId: string, tx: Pick<Tx, "select"> = db) =>
  tx
    .select({ id: users.id, name: sql<string>`COALESCE(${users.name}, ${users.email})`, phone: users.phone })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(outletMembers, eq(outletMembers.membershipId, memberships.id))
    .where(
      and(
        eq(memberships.tenantId, tenantId),
        eq(memberships.role, "driver"),
        eq(outletMembers.outletId, outletId),
        isNull(users.disabledAt),
      ),
    )
    .orderBy(users.name);

/** Open deliveries, oldest first. A driver passes their own id and sees only theirs. */
export async function getDeliveries(outletId: string, driverId?: string) {
  const open = await db
    .select({ order: orders, driverName: sql<string | null>`COALESCE(${users.name}, ${users.email})` })
    .from(orders)
    .leftJoin(users, eq(users.id, orders.driverId))
    .where(
      and(
        eq(orders.outletId, outletId),
        eq(orders.orderType, "delivery"),
        inArray(orders.status, OPEN_STATUSES),
        driverId ? eq(orders.driverId, driverId) : undefined,
      ),
    )
    .orderBy(asc(orders.createdAt));
  if (open.length === 0) return [];
  const ids = open.map((o) => o.order.id);
  const items = await db.select().from(orderItems).where(inArray(orderItems.orderId, ids)).orderBy(asc(orderItems.createdAt));
  const paid = await db.execute<{ order_id: string; net: string }>(
    sql`SELECT order_id, SUM(CASE kind WHEN 'payment' THEN amount WHEN 'reversal' THEN -amount ELSE 0 END)::text AS net
        FROM payments WHERE order_id IN ${ids} GROUP BY order_id`,
  );
  return open.map(({ order, driverName }) => {
    const received = toPaise(paid.rows.find((p) => p.order_id === order.id)?.net ?? 0);
    return {
      order,
      driverName,
      due: fromPaise(Math.max(toPaise(order.total) - received, 0)),
      items: items.filter((i) => i.orderId === order.id && i.status !== "voided"),
    };
  });
}

async function lockDelivery(tx: Tx, actor: Actor, orderId: string, onlyOwn: boolean) {
  if (!isUuid(orderId)) throw new AppError("This delivery was not found");
  const order = await lockOrder(tx, actor, orderId);
  if (order.orderType !== "delivery") throw new AppError("This order is not a delivery");
  // The same words as for an order that does not exist: a driver learns nothing about other people's orders.
  if (onlyOwn && order.driverId !== actor.userId) throw new AppError("This order was not found at this outlet");
  if (order.status === "completed" || order.status === "cancelled") throw new AppError("This order is already closed");
  return order;
}

export async function assignDriver(actor: Actor, orderId: string, driverId: string | null) {
  await db.transaction(async (tx) => {
    const order = await lockDelivery(tx, actor, orderId, false);
    if (order.deliveredAt) throw new AppError("This was already delivered");
    const drivers = await getDrivers(actor.tenantId, actor.outletId, tx);
    const driver = drivers.find((d) => d.id === driverId);
    if (driverId && !driver) throw new AppError("This driver does not work at this outlet");
    await tx.update(orders).set({ driverId, updatedAt: new Date() }).where(eq(orders.id, orderId));
    await logAudit(tx, actor, "delivery.assign", driver ? `Gave the delivery to ${driver.name}` : "Took the delivery back from the driver", orderId);
  });
}

export async function dispatchDelivery(actor: Actor, orderId: string, onlyOwn: boolean) {
  await db.transaction(async (tx) => {
    const order = await lockDelivery(tx, actor, orderId, onlyOwn);
    if (order.dispatchedAt) return;
    if (order.status !== "ready") throw new AppError("The kitchen is not finished with this order");
    const [sent] = await tx
      .update(orders)
      .set({ dispatchedAt: new Date(), updatedAt: new Date() })
      .where(eq(orders.id, orderId))
      .returning();
    await logAudit(tx, actor, "delivery.dispatch", "The delivery left the restaurant", orderId);
    await notifyOrder(tx, sent, "on_way");
  });
}

/** Cash the driver collected is entered by the cashier afterwards; until then the order stays open. */
export async function finishDelivery(actor: Actor, orderId: string, onlyOwn: boolean) {
  await db.transaction(async (tx) => {
    const order = await lockDelivery(tx, actor, orderId, onlyOwn);
    if (order.deliveredAt) return;
    if (!order.dispatchedAt) throw new AppError("Send the order off first");
    const now = new Date();
    await tx.update(orders).set({ deliveredAt: now }).where(eq(orders.id, orderId));
    await tx
      .update(orderItems)
      .set({ status: "served", servedAt: now })
      .where(and(eq(orderItems.orderId, orderId), eq(orderItems.status, "ready")));
    await logAudit(tx, actor, "delivery.done", "Delivered", orderId);
    await recalculateOrder(tx, orderId);
  });
}
