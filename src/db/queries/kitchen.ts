import { and, asc, eq, exists, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { kitchenTickets, orderItems, orders } from "@/db/schema";
import { isUuid } from "@/lib/utils";

const UNFINISHED = ["queued", "preparing"] as const;

/** Tickets the kitchen still has to act on, oldest first, plus cancellations it has not seen. */
export async function getKitchenTickets(outletId: string) {
  const tickets = await db
    .select({
      ticket: kitchenTickets,
      orderType: orders.orderType,
      tableNumber: orders.tableNumber,
      guestName: orders.guestName,
    })
    .from(kitchenTickets)
    .innerJoin(orders, eq(orders.id, kitchenTickets.orderId))
    .where(
      and(
        eq(kitchenTickets.outletId, outletId),
        or(
          and(eq(kitchenTickets.kind, "cancel"), isNull(kitchenTickets.acknowledgedAt)),
          exists(
            db
              .select({ id: orderItems.id })
              .from(orderItems)
              .where(and(eq(orderItems.ticketId, kitchenTickets.id), inArray(orderItems.status, UNFINISHED))),
          ),
        ),
      ),
    )
    .orderBy(asc(kitchenTickets.createdAt))
    .limit(100);
  return withItems(tickets);
}

export async function getKitchenTicket(tenantId: string, outletIds: string[], ticketId: string) {
  if (!isUuid(ticketId)) return null;
  const rows = await db
    .select({
      ticket: kitchenTickets,
      orderType: orders.orderType,
      tableNumber: orders.tableNumber,
      guestName: orders.guestName,
    })
    .from(kitchenTickets)
    .innerJoin(orders, eq(orders.id, kitchenTickets.orderId))
    .where(
      and(
        eq(kitchenTickets.id, ticketId),
        eq(kitchenTickets.tenantId, tenantId),
        inArray(kitchenTickets.outletId, outletIds),
      ),
    );
  return (await withItems(rows))[0] ?? null;
}

async function withItems<T extends { ticket: typeof kitchenTickets.$inferSelect }>(tickets: T[]) {
  if (tickets.length === 0) return [];
  const ids = tickets.map((t) => t.ticket.id);
  const items = await db
    .select()
    .from(orderItems)
    .where(or(inArray(orderItems.ticketId, ids), inArray(orderItems.voidTicketId, ids)))
    .orderBy(asc(orderItems.createdAt), asc(orderItems.id));
  return tickets.map((t) => ({
    ...t,
    items: items.filter((i) => (t.ticket.kind === "cancel" ? i.voidTicketId : i.ticketId) === t.ticket.id),
  }));
}

export async function acknowledgeTicket(outletId: string, ticketId: string) {
  await db
    .update(kitchenTickets)
    .set({ acknowledgedAt: new Date() })
    .where(and(eq(kitchenTickets.id, ticketId), eq(kitchenTickets.outletId, outletId), eq(kitchenTickets.kind, "cancel")));
}

export async function getTicketsForOrder(orderId: string) {
  return db.select().from(kitchenTickets).where(eq(kitchenTickets.orderId, orderId)).orderBy(asc(kitchenTickets.createdAt));
}
