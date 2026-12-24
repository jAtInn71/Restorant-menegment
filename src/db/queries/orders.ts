import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { menuItems, orderItems, orders } from "@/db/schema";

export type CartLine = { menuItemId: string; quantity: number };

export type NewOrderInput = {
  customerId?: string | null;
  guestName?: string;
  guestPhone?: string;
  orderType: "dine_in" | "takeaway";
  tableId?: string;
  tableNumber?: string;
  items: CartLine[];
};

/**
 * Creates an order + its line items in one transaction, pricing every line
 * from the current menu_items row server-side (never trusting a client-sent
 * price) and snapshotting name/price onto order_items so later menu edits
 * never rewrite historical orders.
 */
export async function createOrder(tenantId: string, taxRate: number, input: NewOrderInput) {
  if (input.items.length === 0) throw new Error("Cannot place an empty order");

  return db.transaction(async (tx) => {
    const menuItemIds = input.items.map((i) => i.menuItemId);
    const rows = await tx
      .select()
      .from(menuItems)
      .where(eq(menuItems.tenantId, tenantId));
    const byId = new Map(rows.map((r) => [r.id, r]));

    let subtotal = 0;
    const lineData = input.items.map((line) => {
      const item = byId.get(line.menuItemId);
      if (!item || !item.isAvailable) {
        throw new Error(`Menu item ${line.menuItemId} is not available`);
      }
      const price = Number(item.price);
      subtotal += price * line.quantity;
      return {
        menuItemId: item.id,
        nameSnapshot: item.name,
        priceSnapshot: item.price,
        quantity: line.quantity,
      };
    });

    const tax = Math.round(subtotal * taxRate * 100) / 100;
    const total = subtotal + tax;

    const [order] = await tx
      .insert(orders)
      .values({
        tenantId,
        customerId: input.customerId ?? null,
        guestName: input.guestName,
        guestPhone: input.guestPhone,
        orderType: input.orderType,
        tableId: input.tableId,
        tableNumber: input.tableNumber,
        subtotal: subtotal.toFixed(2),
        tax: tax.toFixed(2),
        total: total.toFixed(2),
      })
      .returning();

    await tx.insert(orderItems).values(
      lineData.map((line) => ({
        ...line,
        orderId: order.id,
        tenantId,
      })),
    );

    return order;
  });
}

export async function getOrderById(tenantId: string, orderId: string) {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.tenantId, tenantId), eq(orders.id, orderId)))
    .limit(1);
  if (!order) return null;

  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  return { order, items };
}

export async function getOrdersForTenant(
  tenantId: string,
  opts: { status?: (typeof orders.$inferSelect)["status"] } = {},
) {
  const conditions = [eq(orders.tenantId, tenantId)];
  if (opts.status) conditions.push(eq(orders.status, opts.status));
  return db
    .select()
    .from(orders)
    .where(and(...conditions))
    .orderBy(desc(orders.createdAt));
}

export async function getOrdersForCustomer(tenantId: string, customerId: string) {
  return db
    .select()
    .from(orders)
    .where(and(eq(orders.tenantId, tenantId), eq(orders.customerId, customerId)))
    .orderBy(desc(orders.createdAt));
}

export async function updateOrderStatus(
  tenantId: string,
  orderId: string,
  status: (typeof orders.$inferSelect)["status"],
) {
  const [updated] = await db
    .update(orders)
    .set({ status, updatedAt: new Date() })
    .where(and(eq(orders.tenantId, tenantId), eq(orders.id, orderId)))
    .returning();
  return updated ?? null;
}

export async function updateOrderPayment(
  tenantId: string,
  orderId: string,
  payment: {
    paymentStatus: (typeof orders.$inferSelect)["paymentStatus"];
    paymentGatewayOrderId?: string;
    paymentGatewayPaymentId?: string;
  },
) {
  const [updated] = await db
    .update(orders)
    .set({ ...payment, updatedAt: new Date() })
    .where(and(eq(orders.tenantId, tenantId), eq(orders.id, orderId)))
    .returning();
  return updated ?? null;
}

export async function getOrderItemsSorted(orderId: string) {
  return db.select().from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(asc(orderItems.id));
}
