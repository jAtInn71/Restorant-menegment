export const ORDER_STATUSES = ["pending", "preparing", "ready", "completed", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const OPEN_STATUSES = ["pending", "preparing", "ready"] as const satisfies OrderStatus[];

export type ItemStatus = "queued" | "preparing" | "ready" | "served" | "voided";

/** Which statuses an item may move from. The kitchen may skip "preparing" for things like bottled water. */
export const ITEM_MOVES = {
  preparing: ["queued"],
  ready: ["queued", "preparing"],
  served: ["ready"],
} as const satisfies Partial<Record<ItemStatus, ItemStatus[]>>;

export function isOrderStatus(value: unknown): value is OrderStatus {
  return ORDER_STATUSES.includes(value as OrderStatus);
}

/** An order's status always follows from its items and whether the bill is settled. */
export function deriveOrderStatus(items: ItemStatus[], settled: boolean): OrderStatus {
  const active = items.filter((s) => s !== "voided");
  if (active.length === 0) return "cancelled";
  if (active.every((s) => s === "served") && settled) return "completed";
  if (active.every((s) => s === "ready" || s === "served")) return "ready";
  if (active.every((s) => s === "queued")) return "pending";
  return "preparing";
}
