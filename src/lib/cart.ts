import { MAX_ITEM_QUANTITY } from "@/lib/cart-limits";

/** A dish being ordered, in the customer's cart or on the staff order screen. */
export type CartItem = {
  menuItemId: string;
  name: string;
  /** One unit including its size and add-ons, for display only: the server prices every order itself. */
  price: number;
  quantity: number;
  taxRate?: number;
  variantId?: string;
  modifierIds?: string[];
  /** Readable size and add-ons. */
  details?: string;
  note?: string;
};
export type NewCartItem = Omit<CartItem, "quantity">;

/** The same dish with different options is a different line. */
export function lineKey(item: NewCartItem) {
  return [item.menuItemId, item.variantId ?? "", ...[...(item.modifierIds ?? [])].sort(), item.note ?? ""].join("|");
}

export function addLine(items: CartItem[], item: NewCartItem, quantity = 1): CartItem[] {
  const key = lineKey(item);
  const existing = items.find((i) => lineKey(i) === key);
  return existing
    ? setLineQuantity(items, key, existing.quantity + quantity)
    : [...items, { ...item, quantity: Math.min(quantity, MAX_ITEM_QUANTITY) }];
}

export function setLineQuantity(items: CartItem[], key: string, quantity: number): CartItem[] {
  if (quantity <= 0) return items.filter((i) => lineKey(i) !== key);
  return items.map((i) => (lineKey(i) === key ? { ...i, quantity: Math.min(quantity, MAX_ITEM_QUANTITY) } : i));
}

/** What is sent to the server: choices and quantities, never prices. */
export function toOrderLines(items: CartItem[]) {
  return items.map(({ menuItemId, variantId, modifierIds, quantity, note }) => ({
    menuItemId,
    variantId,
    modifierIds: modifierIds ?? [],
    quantity,
    note,
  }));
}
