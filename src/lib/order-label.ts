import type { orders } from "@/db/schema";

type OrderPlace = Pick<typeof orders.$inferSelect, "orderType" | "tableNumber" | "guestName">;

/** What staff call an order: its table, or the guest for takeaway. */
export function orderLabel(order: OrderPlace) {
  if (order.orderType === "dine_in") return order.tableNumber ? `Table ${order.tableNumber}` : "Dine-in";
  if (order.orderType === "delivery") return order.guestName ? `Delivery · ${order.guestName}` : "Delivery";
  return order.guestName ? `Takeaway · ${order.guestName}` : "Takeaway";
}

export const shortId = (id: string) => `#${id.slice(0, 8).toUpperCase()}`;

const PAYMENT_STATUS: Record<string, { text: string; color: string }> = {
  pending: { text: "Unpaid", color: "bg-slate-100 text-slate-600" },
  partial: { text: "Part paid", color: "bg-amber-100 text-amber-800" },
  paid: { text: "Paid", color: "bg-emerald-100 text-emerald-800" },
  failed: { text: "Payment failed", color: "bg-red-100 text-red-800" },
  refunded: { text: "Refunded", color: "bg-red-100 text-red-800" },
};
export const paymentStatusInfo = (status: string) => PAYMENT_STATUS[status] ?? PAYMENT_STATUS.pending;

export const METHOD_LABELS = { cash: "Cash", upi: "UPI", card: "Card", other: "Other" } as const;
export const ALL_METHOD_LABELS = { ...METHOD_LABELS, online: "Online" } as const;
