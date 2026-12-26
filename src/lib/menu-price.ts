import type { MenuItemWithOptions } from "@/db/queries/menu";
import { formatCurrency } from "@/lib/format";

/** "₹60", or "from ₹60" when sizes have different prices. */
export function priceLabel(item: MenuItemWithOptions, currency: string, from = (price: string) => `from ${price}`) {
  const prices = item.variants.map((v) => Number(v.price));
  if (prices.length === 0) return formatCurrency(item.price, currency);
  const lowest = formatCurrency(Math.min(...prices), currency);
  return new Set(prices).size > 1 ? from(lowest) : lowest;
}
