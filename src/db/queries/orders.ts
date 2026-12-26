import { and, asc, desc, eq, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  bills,
  deliveryAreas,
  kitchenTickets,
  menuItemModifierGroups,
  menuItems,
  modifierGroups,
  modifiers,
  itemVariants,
  orderItems,
  orders,
  outlets,
  payments,
  tables,
  type ModifierSnapshot,
  type tenants,
} from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { lockGuest, pricePoints, syncPoints } from "@/db/queries/loyalty";
import { notifyOrder } from "@/db/queries/messages";
import { takeStockForItems, wasteVoidedItem } from "@/db/queries/stock";
import { businessDate, lockRequest, nextNumber, type Actor, type Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { deliveryCharge } from "@/lib/delivery";
import { calculateTotals, fromPaise, toPaise } from "@/lib/money";
import { deriveOrderStatus, ITEM_MOVES, OPEN_STATUSES, type OrderStatus } from "@/lib/order-status";
import { isUuid } from "@/lib/utils";
import { cartLinesSchema, type CartLine } from "@/lib/validation";

export type { CartLine };
export type Order = typeof orders.$inferSelect;
export type OrderTenant = Pick<
  typeof tenants.$inferSelect,
  "id" | "timezone" | "taxRate" | "pricesIncludeTax" | "roundOff" | "loyaltyEarn"
>;

/**
 * Prices every line from the current menu, never from what the browser sent,
 * and checks that sizes and add-ons really belong to the dish.
 */
async function priceLines(tx: Tx, tenant: OrderTenant, input: CartLine[]) {
  const parsed = cartLinesSchema.safeParse(input);
  if (!parsed.success) throw new AppError("The order has an invalid item or quantity");
  const lines = parsed.data;
  const itemIds = [...new Set(lines.map((l) => l.menuItemId))];

  const items = await tx
    .select()
    .from(menuItems)
    .where(and(eq(menuItems.tenantId, tenant.id), inArray(menuItems.id, itemIds)));
  const variants = await tx.select().from(itemVariants).where(inArray(itemVariants.menuItemId, itemIds));
  const options = await tx
    .select({ itemId: menuItemModifierGroups.menuItemId, group: modifierGroups, modifier: modifiers })
    .from(menuItemModifierGroups)
    .innerJoin(modifierGroups, eq(modifierGroups.id, menuItemModifierGroups.groupId))
    .leftJoin(modifiers, eq(modifiers.groupId, modifierGroups.id))
    .where(inArray(menuItemModifierGroups.menuItemId, itemIds));

  return lines.map((line) => {
    const item = items.find((i) => i.id === line.menuItemId);
    if (!item) throw new AppError("A dish in the order is no longer available");
    if (!item.isAvailable) throw new AppError(`${item.name} is not available right now`);

    const sizes = variants.filter((v) => v.menuItemId === item.id);
    const size = sizes.find((v) => v.id === line.variantId);
    if (sizes.length > 0 ? !size : line.variantId) throw new AppError(`Choose a size for ${item.name}`);

    const chosenIds = new Set(line.modifierIds);
    const chosen: ModifierSnapshot[] = [];
    const itemOptions = options.filter((o) => o.itemId === item.id);
    for (const group of new Map(itemOptions.map((o) => [o.group.id, o.group])).values()) {
      const picked = itemOptions.filter((o) => o.group.id === group.id && o.modifier && chosenIds.has(o.modifier.id));
      if (picked.length < group.minSelect || picked.length > group.maxSelect) {
        throw new AppError(`Check the "${group.name}" choices for ${item.name}`);
      }
      chosen.push(...picked.map(({ modifier: m }) => ({ id: m!.id, name: m!.name, price: m!.price })));
    }
    if (chosen.length !== line.modifierIds.length) throw new AppError(`An option for ${item.name} is not available`);

    const unit = toPaise(size?.price ?? item.price) + chosen.reduce((sum, m) => sum + toPaise(m.price), 0);
    return {
      menuItemId: item.id,
      variantId: size?.id,
      nameSnapshot: size ? `${item.name} (${size.name})` : item.name,
      priceSnapshot: fromPaise(unit),
      modifiers: chosen,
      taxRate: item.taxRate ?? tenant.taxRate,
      quantity: line.quantity,
      note: line.note || null,
    };
  });
}

async function createTicket(
  tx: Tx,
  timeZone: string,
  order: Order,
  values: { kind: "new" | "cancel"; createdBy?: string | null; requestKey?: string },
) {
  const day = businessDate(timeZone);
  const number = await nextNumber(tx, order.outletId, "ticket", day);
  const [ticket] = await tx
    .insert(kitchenTickets)
    .values({ ...values, tenantId: order.tenantId, outletId: order.outletId, orderId: order.id, number, businessDate: day })
    .returning();
  return ticket;
}

async function sendItems(
  tx: Tx,
  tenant: OrderTenant,
  order: Order,
  lines: CartLine[],
  opts: { createdBy?: string | null; requestKey?: string },
) {
  const priced = await priceLines(tx, tenant, lines);
  const ticket = await createTicket(tx, tenant.timezone, order, { kind: "new", ...opts });
  await tx
    .insert(orderItems)
    .values(priced.map((line) => ({ ...line, orderId: order.id, tenantId: tenant.id, ticketId: ticket.id })));
}

/**
 * Every change to an order starts here, so changes to one order happen strictly
 * one after another. Locks are always taken order, table, shift, counter, then stock;
 * mixing that order up could make two staff members block each other forever.
 */
export async function lockOrder(tx: Tx, scope: { tenantId: string; outletId: string }, orderId: string) {
  const [order] = await tx
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.tenantId, scope.tenantId), eq(orders.outletId, scope.outletId)))
    .for("update");
  if (!order) throw new AppError("This order was not found at this outlet");
  if (order.tableId) await tx.select({ id: tables.id }).from(tables).where(eq(tables.id, order.tableId)).for("update");
  return order;
}

export async function getLiveBill(tx: Tx, orderId: string) {
  const [bill] = await tx.select().from(bills).where(and(eq(bills.orderId, orderId), isNull(bills.voidedAt)));
  return bill ?? null;
}

/** Paise received (less entry mistakes) and paise given back. */
export async function getOrderMoney(tx: Pick<Tx, "select">, orderId: string) {
  const [row] = await tx
    .select({
      received: sql<string>`COALESCE(SUM(CASE ${payments.kind} WHEN 'payment' THEN ${payments.amount} WHEN 'reversal' THEN -${payments.amount} END), 0)`,
      refunded: sql<string>`COALESCE(SUM(${payments.amount}) FILTER (WHERE ${payments.kind} = 'refund'), 0)`,
    })
    .from(payments)
    .where(eq(payments.orderId, orderId));
  return { received: toPaise(row.received), refunded: toPaise(row.refunded) };
}

async function assertEditable(tx: Tx, order: Order) {
  if (order.status === "completed" || order.status === "cancelled") throw new AppError("This order is already closed");
  if (await getLiveBill(tx, order.id)) throw new AppError("The bill is already made. Void it first to change the order");
  if (order.dispatchedAt) throw new AppError("The driver has left with this order. Take a new order instead");
}

type Priced = Pick<typeof orderItems.$inferSelect, "priceSnapshot" | "quantity" | "taxRate">;

/** The one way an order's items and rules become amounts, for the running total and the bill alike. */
export const orderTotals = (order: Order, items: Priced[]) =>
  calculateTotals(
    items.map((i) => ({ price: i.priceSnapshot, quantity: i.quantity, taxRate: i.taxRate })),
    {
      pricesIncludeTax: order.pricesIncludeTax,
      roundOff: order.roundsTotal,
      discount: order.discountType && { type: order.discountType, value: order.discountValue! },
      delivery: { charge: order.deliveryCharge, taxRate: order.deliveryTaxRate },
    },
  );

/**
 * Brings totals, payment status, order status and the table back in line after
 * any change. The caller must hold the order lock.
 */
export async function recalculateOrder(tx: Tx, orderId: string) {
  const [order] = await tx.select().from(orders).where(eq(orders.id, orderId));
  const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  const active = items.filter((i) => i.status !== "voided");
  const bill = await getLiveBill(tx, orderId);
  const { received, refunded } = await getOrderMoney(tx, orderId);
  const changes: Partial<typeof orders.$inferInsert> = { updatedAt: new Date() };

  // A bill fixes the amounts, and a cancelled order keeps its last total for the record.
  let total = toPaise(order.total);
  if (!bill && active.length > 0) {
    const t = orderTotals(order, active);
    total = t.total;
    Object.assign(changes, {
      subtotal: fromPaise(t.subtotal),
      discount: fromPaise(t.discount),
      tax: fromPaise(t.tax),
      roundOff: fromPaise(t.roundOff),
      total: fromPaise(t.total),
    });
  }

  // Payments without a bill only exist on orders from before bills were introduced.
  const settled = bill ? received >= total : received > 0 && received >= total;
  changes.paymentStatus =
    received > 0 && refunded >= received ? "refunded" : settled ? "paid" : received > 0 ? "partial" : "pending";
  changes.status = deriveOrderStatus(items.map((i) => i.status), settled);

  const [updated] = await tx.update(orders).set(changes).where(eq(orders.id, orderId)).returning();
  const closed = updated.status === "completed" || updated.status === "cancelled";
  if (closed && order.status !== updated.status && order.tableId) {
    await releaseTable(tx, order.tableId, updated.status === "completed" ? "cleaning" : "available");
  }
  if (order.status !== updated.status) await notifyOrder(tx, updated);
  await syncPoints(tx, updated, { received, refunded });
  return updated;
}

async function releaseTable(tx: Tx, tableId: string, status: "cleaning" | "available") {
  const [stillOpen] = await tx
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.tableId, tableId), inArray(orders.status, OPEN_STATUSES)))
    .limit(1);
  if (!stillOpen) await tx.update(tables).set({ status, updatedAt: new Date() }).where(eq(tables.id, tableId));
}

export type NewOrderInput = {
  outletId: string;
  source: "online" | "staff";
  openedBy?: string;
  customerId?: string | null;
  guestName?: string;
  guestPhone?: string;
  guestCount?: number;
  orderType: Order["orderType"];
  /** Only for deliveries. The charge is worked out here, never taken from the browser. */
  delivery?: { areaId: string; address: string };
  tableId?: string;
  tableNumber?: string;
  items: CartLine[];
  /** Same key, same order: protects against double taps and retries on bad networks. */
  requestKey?: string;
};

export async function createOrder(tenant: OrderTenant, input: NewOrderInput): Promise<Order> {
  return db.transaction(async (tx) => {
    await lockRequest(tx, tenant.id, input.requestKey);
    if (input.requestKey) {
      const [existing] = await tx
        .select({ order: orders })
        .from(kitchenTickets)
        .innerJoin(orders, eq(orders.id, kitchenTickets.orderId))
        .where(and(eq(kitchenTickets.tenantId, tenant.id), eq(kitchenTickets.requestKey, input.requestKey)));
      if (existing) return existing.order;
    }

    const [outlet] = await tx
      .select()
      .from(outlets)
      .where(and(eq(outlets.id, input.outletId), eq(outlets.tenantId, tenant.id), eq(outlets.isActive, true)))
      .for("share");
    if (!outlet) throw new AppError("This outlet was not found");
    if (input.source === "online" && !outlet.acceptingOrders) {
      throw new AppError(`${outlet.name} is not taking online orders right now`);
    }

    let table: typeof tables.$inferSelect | undefined;
    if (input.tableId && input.orderType === "dine_in") {
      [table] = await tx
        .select()
        .from(tables)
        .where(and(eq(tables.id, input.tableId), eq(tables.outletId, outlet.id)))
        .for("update");
      if (!table) throw new AppError("This table was not found");
      if (input.source === "staff") {
        const [open] = await tx
          .select({ id: orders.id })
          .from(orders)
          .where(and(eq(orders.tableId, table.id), eq(orders.source, "staff"), inArray(orders.status, OPEN_STATUSES)));
        if (open) throw new AppError(`${table.name} already has an open order. Add the items to it`);
      }
      await tx.update(tables).set({ status: "occupied", updatedAt: new Date() }).where(eq(tables.id, table.id));
    }

    let area: typeof deliveryAreas.$inferSelect | undefined;
    if (input.orderType === "delivery") {
      if (!input.delivery) throw new AppError("Enter the address for the delivery");
      [area] = await tx
        .select()
        .from(deliveryAreas)
        .where(and(eq(deliveryAreas.id, input.delivery.areaId), eq(deliveryAreas.outletId, outlet.id), eq(deliveryAreas.isActive, true)));
      if (!area) throw new AppError(`${outlet.name} does not deliver to this area`);
    }

    const [order] = await tx
      .insert(orders)
      .values({
        tenantId: tenant.id,
        outletId: outlet.id,
        source: input.source,
        openedBy: input.openedBy,
        customerId: input.customerId,
        guestName: input.guestName,
        guestPhone: input.guestPhone,
        guestCount: input.guestCount,
        orderType: input.orderType,
        tableId: table?.id,
        tableNumber: table?.name ?? (input.orderType === "dine_in" ? input.tableNumber : undefined),
        deliveryArea: area?.name,
        deliveryAddress: area && input.delivery!.address,
        deliveryTaxRate: area ? tenant.taxRate : undefined,
        pricesIncludeTax: tenant.pricesIncludeTax,
        roundsTotal: tenant.roundOff,
        loyaltyEarn: tenant.loyaltyEarn,
        subtotal: "0",
        tax: "0",
        total: "0",
      })
      .returning();
    await sendItems(tx, tenant, order, input.items, { createdBy: input.openedBy, requestKey: input.requestKey });
    if (area) {
      const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id));
      const { subtotal } = orderTotals(order, items);
      if (subtotal < toPaise(area.minOrder)) {
        throw new AppError(`The smallest order for ${area.name} is ₹${fromPaise(toPaise(area.minOrder))} of food`);
      }
      await tx.update(orders).set({ deliveryCharge: fromPaise(deliveryCharge(area, subtotal)) }).where(eq(orders.id, order.id));
    }
    const placed = await recalculateOrder(tx, order.id);
    if (input.source === "online") await notifyOrder(tx, placed);
    return placed;
  });
}

/** Adds another round to an open order as a new kitchen ticket. */
export async function addItems(
  tenant: OrderTenant,
  actor: Actor,
  orderId: string,
  lines: CartLine[],
  requestKey?: string,
) {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, actor, orderId);
    if (requestKey) {
      const [sent] = await tx
        .select({ id: kitchenTickets.id })
        .from(kitchenTickets)
        .where(and(eq(kitchenTickets.orderId, orderId), eq(kitchenTickets.requestKey, requestKey)));
      if (sent) return order;
    }
    await assertEditable(tx, order);
    await sendItems(tx, tenant, order, lines, { createdBy: actor.userId, requestKey });
    return recalculateOrder(tx, orderId);
  });
}

/** Moves items forward: everything on the order, one ticket, or one item. Items already further along are left alone. */
export async function advanceItems(
  actor: Actor,
  orderId: string,
  to: keyof typeof ITEM_MOVES,
  only: { itemId?: string; ticketId?: string } = {},
) {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, actor, orderId);
    if (to === "served" && order.orderType === "delivery") throw new AppError("Finish this order under Deliveries");
    const now = new Date();
    const scope = and(
      eq(orderItems.orderId, orderId),
      inArray(orderItems.status, ITEM_MOVES[to]),
      only.itemId ? eq(orderItems.id, only.itemId) : undefined,
      only.ticketId ? eq(orderItems.ticketId, only.ticketId) : undefined,
    );
    // Leaving the queue is the moment cooking starts, and so the moment materials are used.
    const starting = await tx.select().from(orderItems).where(and(scope, eq(orderItems.status, "queued")));
    const moved = await tx
      .update(orderItems)
      .set({
        status: to,
        ...(to !== "served" && { startedAt: sql`COALESCE(${orderItems.startedAt}, ${now.toISOString()}::timestamptz)` }),
        ...(to === "ready" && { readyAt: now }),
        ...(to === "served" && { servedAt: now }),
      })
      .where(scope)
      .returning({ id: orderItems.id });
    if (moved.length === 0) return null;
    await takeStockForItems(tx, actor, starting);
    return recalculateOrder(tx, orderId);
  });
}

export async function voidItem(
  timeZone: string,
  actor: Actor,
  orderId: string,
  itemId: string,
  quantity: number,
  reason: string,
) {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, actor, orderId);
    await assertEditable(tx, order);
    const [item] = await tx
      .select()
      .from(orderItems)
      .where(and(eq(orderItems.id, itemId), eq(orderItems.orderId, orderId), ne(orderItems.status, "voided")));
    if (!item) throw new AppError("This item was already removed");
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > item.quantity) {
      throw new AppError(`Enter a quantity from 1 to ${item.quantity}`);
    }

    // Nothing to tell the kitchen about food that already reached the table.
    const ticket =
      item.status === "served"
        ? null
        : await createTicket(tx, timeZone, order, { kind: "cancel", createdBy: actor.userId });
    const voided = { status: "voided" as const, voidReason: reason, voidTicketId: ticket?.id };
    let voidedRowId = itemId;
    if (quantity === item.quantity) {
      await tx.update(orderItems).set(voided).where(eq(orderItems.id, itemId));
    } else {
      await tx.update(orderItems).set({ quantity: item.quantity - quantity }).where(eq(orderItems.id, itemId));
      const { id: _id, ...copy } = item;
      void _id;
      const [row] = await tx.insert(orderItems).values({ ...copy, ...voided, quantity }).returning({ id: orderItems.id });
      voidedRowId = row.id;
    }
    await wasteVoidedItem(tx, actor, item, { rowId: voidedRowId, quantity }, `${quantity} × ${item.nameSnapshot}: ${reason}`);
    await logAudit(tx, actor, "item.void", `Removed ${quantity} × ${item.nameSnapshot}: ${reason}`, orderId);
    const updated = await recalculateOrder(tx, orderId);
    if (updated.status === "cancelled") {
      await tx.update(orders).set({ cancelReason: reason }).where(eq(orders.id, orderId));
    }
    return updated;
  });
}

export async function cancelOrder(timeZone: string, actor: Actor, orderId: string, reason: string) {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, actor, orderId);
    if (order.status === "completed" || order.status === "cancelled") throw new AppError("This order is already closed");
    const { received, refunded } = await getOrderMoney(tx, orderId);
    if (received > refunded) throw new AppError("This order has been paid. Refund the payment first");
    if (received === 0 && (await getLiveBill(tx, orderId))) throw new AppError("Void the bill first");

    const active = await tx
      .select()
      .from(orderItems)
      .where(and(eq(orderItems.orderId, orderId), ne(orderItems.status, "voided")));
    const ticket =
      active.some((i) => i.status !== "served")
        ? await createTicket(tx, timeZone, order, { kind: "cancel", createdBy: actor.userId })
        : null;
    await tx
      .update(orderItems)
      .set({ status: "voided", voidReason: reason, voidTicketId: ticket?.id })
      .where(and(eq(orderItems.orderId, orderId), ne(orderItems.status, "voided")));
    for (const item of active) {
      const label = `${item.quantity} × ${item.nameSnapshot}: ${reason}`;
      await wasteVoidedItem(tx, actor, item, { rowId: item.id, quantity: item.quantity }, label);
    }
    await tx.update(orders).set({ cancelReason: reason }).where(eq(orders.id, orderId));
    await logAudit(tx, actor, "order.cancel", `Cancelled the order (₹${order.total}): ${reason}`, orderId);
    return recalculateOrder(tx, orderId);
  });
}

/** `limitPercent` is the most this person may give; undefined means no limit. */
export async function setDiscount(
  actor: Actor,
  orderId: string,
  discount: { type: "amount" | "percent"; value: number; reason: string } | null,
  limitPercent?: number,
) {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, actor, orderId);
    await assertEditable(tx, order);
    await tx
      .update(orders)
      .set({
        discountType: discount?.type ?? null,
        discountValue: discount ? discount.value.toFixed(2) : null,
        discountReason: discount?.reason ?? null,
        loyaltyPoints: 0,
      })
      .where(eq(orders.id, orderId));
    const updated = await recalculateOrder(tx, orderId);
    if (limitPercent !== undefined && toPaise(updated.discount) * 100 > toPaise(updated.subtotal) * limitPercent) {
      throw new AppError(`You can give up to ${limitPercent}%. Ask a manager for a larger discount`);
    }
    await logAudit(
      tx,
      actor,
      discount ? "order.discount" : "order.discount_removed",
      discount ? `Discount of ₹${updated.discount}: ${discount.reason}` : `Removed the discount of ₹${order.discount}`,
      orderId,
    );
    return updated;
  });
}

const NO_DISCOUNT = { discountType: null, discountValue: null, discountReason: null, loyaltyPoints: 0 };

/** Writes down who the guest is, so that the order can earn and use points. */
export async function setGuest(actor: Actor, orderId: string, guest: { name: string | null; phone: string | null }) {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, actor, orderId);
    if (order.status === "completed" || order.status === "cancelled") throw new AppError("This order is already closed");
    if (order.orderType === "delivery" && !(guest.name && guest.phone)) throw new AppError("The driver needs a name and a phone number");
    const changed = order.guestPhone !== guest.phone;
    if (changed && order.customerId) throw new AppError("The guest ordered with their own login, so the number stays");
    if (changed && order.loyaltyPoints > 0) await assertEditable(tx, order);
    await tx
      .update(orders)
      .set({ guestName: guest.name, guestPhone: guest.phone, ...(changed && order.loyaltyPoints > 0 && NO_DISCOUNT) })
      .where(eq(orders.id, orderId));
    return recalculateOrder(tx, orderId);
  });
}

/**
 * Pays part of an order with points, or takes them off again (0). They count as
 * the order's discount, so there can only be one or the other.
 */
export async function applyPoints(
  actor: { tenantId: string; outletId: string; userId: string | null },
  orderId: string,
  points: number,
  /** Set when a guest does it alone: only their own, proven number counts. */
  ownPhone?: string,
) {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, actor, orderId);
    await assertEditable(tx, order);
    if (!order.guestPhone) throw new AppError("Enter the guest's phone number first");
    if (ownPhone !== undefined && ownPhone !== order.guestPhone) throw new AppError("Log in with the phone number of this order");
    if (points === 0) {
      if (order.loyaltyPoints === 0) return order;
      await tx.update(orders).set(NO_DISCOUNT).where(eq(orders.id, orderId));
      return recalculateOrder(tx, orderId);
    }
    if (order.discountType && order.loyaltyPoints === 0) throw new AppError("This order already has a discount. Remove it to use points");
    await lockGuest(tx, order.tenantId, order.guestPhone);
    if (order.loyaltyPoints > 0) {
      // Points already on this order count as still there.
      await tx.update(orders).set(NO_DISCOUNT).where(eq(orders.id, orderId));
      await recalculateOrder(tx, orderId);
    }
    const worth = await pricePoints(tx, order.tenantId, order.guestPhone, points, toPaise(order.subtotal));
    await tx
      .update(orders)
      .set({ discountType: "amount", discountValue: worth, discountReason: `${points} loyalty points`, loyaltyPoints: points })
      .where(eq(orders.id, orderId));
    const updated = await recalculateOrder(tx, orderId);
    await logAudit(tx, actor, "loyalty.use", `Used ${points} points for ₹${updated.discount}`, orderId);
    return updated;
  });
}

/**
 * Where an order goes that was taken without a connection. `arrived` means that
 * it already did. Otherwise it joins the open order of its table, if there is one.
 */
export async function findOrderForWaiting(tenantId: string, outletId: string, requestKey: string, tableId?: string) {
  const [ticket] = await db
    .select({ orderId: kitchenTickets.orderId })
    .from(kitchenTickets)
    .where(and(eq(kitchenTickets.tenantId, tenantId), eq(kitchenTickets.requestKey, requestKey)));
  if (ticket) return { orderId: ticket.orderId, arrived: true };
  if (!tableId) return null;
  const [open] = await db
    .select({ orderId: orders.id })
    .from(orders)
    .where(
      and(
        eq(orders.tenantId, tenantId),
        eq(orders.outletId, outletId),
        eq(orders.tableId, tableId),
        eq(orders.source, "staff"),
        inArray(orders.status, OPEN_STATUSES),
      ),
    )
    .limit(1);
  return open ? { orderId: open.orderId, arrived: false } : null;
}

// ============ Reading ============

/** For the customer's own tracking page, which knows the order id but not the outlet. */
export async function getOrderById(tenantId: string, orderId: string) {
  if (!isUuid(orderId)) return null;
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.tenantId, tenantId), eq(orders.id, orderId)))
    .limit(1);
  if (!order) return null;

  const all = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId))
    .orderBy(asc(orderItems.createdAt), asc(orderItems.id));
  const [bill] = await db.select().from(bills).where(and(eq(bills.orderId, orderId), isNull(bills.voidedAt)));
  return { order, items: all, bill: bill ?? null };
}

export async function getOrdersForTenant(
  tenantId: string,
  opts: { status?: OrderStatus; outletId?: string; q?: string; limit?: number; offset?: number } = {},
) {
  const conditions = [eq(orders.tenantId, tenantId)];
  if (opts.q) {
    // % and _ are wildcards in LIKE; here they mean themselves.
    const text = opts.q.replace(/[\\%_]/g, "\\$&");
    const place = text.replace(/^table\s+/i, "");
    conditions.push(
      or(
        sql`${orders.id}::text ILIKE ${`${text.replace(/^#/, "")}%`}`,
        ilike(orders.guestName, `%${text}%`),
        ilike(orders.guestPhone, `%${text}%`),
        // Tables are found by their whole name, or "1" would also bring 10 to 19.
        sql`${orders.tableNumber} ILIKE ${text}`,
        sql`${orders.tableNumber} ILIKE ${place}`,
      )!,
    );
  }
  if (opts.status) conditions.push(eq(orders.status, opts.status));
  if (opts.outletId) conditions.push(eq(orders.outletId, opts.outletId));
  return db
    .select()
    .from(orders)
    .where(and(...conditions))
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(opts.limit ?? 50)
    .offset(opts.offset ?? 0);
}

/** "2 × Naan, Dal Makhani" for each order. */
export async function getOrderDishes(orderIds: string[]) {
  if (orderIds.length === 0) return new Map<string, string>();
  const rows = await db
    .select({ orderId: orderItems.orderId, name: orderItems.nameSnapshot, quantity: sql<number>`SUM(${orderItems.quantity})::int` })
    .from(orderItems)
    .where(and(inArray(orderItems.orderId, orderIds), ne(orderItems.status, "voided")))
    .groupBy(orderItems.orderId, orderItems.nameSnapshot)
    .orderBy(sql`MIN(${orderItems.createdAt})`, asc(orderItems.nameSnapshot));
  const dishes = new Map<string, string>();
  for (const { orderId, name, quantity } of rows) {
    const before = dishes.get(orderId);
    dishes.set(orderId, `${before ? `${before}, ` : ""}${quantity > 1 ? `${quantity} × ` : ""}${name}`);
  }
  return dishes;
}

export async function getOpenOrders(outletId: string) {
  // The outer id is written out: in a query on one table Drizzle leaves the
  // table name off, and a bare "id" inside a subquery means the inner table's.
  return db
    .select({
      order: orders,
      readyCount: sql<number>`(SELECT COUNT(*)::int FROM order_items i WHERE i.order_id = "orders"."id" AND i.status = 'ready')`,
      hasBill: sql<boolean>`EXISTS (SELECT 1 FROM bills b WHERE b.order_id = "orders"."id" AND b.voided_at IS NULL)`,
    })
    .from(orders)
    .where(and(eq(orders.outletId, outletId), inArray(orders.status, OPEN_STATUSES)))
    .orderBy(asc(orders.createdAt));
}

export async function getOrdersForCustomer(tenantId: string, customerId: string) {
  return db
    .select()
    .from(orders)
    .where(and(eq(orders.tenantId, tenantId), eq(orders.customerId, customerId)))
    .orderBy(desc(orders.createdAt))
    .limit(100);
}

/** So someone who is logged in does not type name, phone and address every time. */
export async function getLastContact(tenantId: string, customerId: string) {
  const [last] = await db
    .select({ name: orders.guestName, phone: orders.guestPhone, address: orders.deliveryAddress })
    .from(orders)
    .where(and(eq(orders.tenantId, tenantId), eq(orders.customerId, customerId)))
    .orderBy(sql`${orders.deliveryAddress} IS NULL`, desc(orders.createdAt))
    .limit(1);
  return last ?? null;
}
