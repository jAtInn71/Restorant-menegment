import { toPaise } from "@/lib/money";

export type DeliveryArea = { id: string; name: string; charge: string; minOrder: string; freeFrom: string | null };

/** In paise. `subtotal` is the food alone, in paise. Used by the cart and by the server, so they always agree. */
export function deliveryCharge(area: Pick<DeliveryArea, "charge" | "freeFrom">, subtotal: number) {
  return area.freeFrom !== null && subtotal >= toPaise(area.freeFrom) ? 0 : toPaise(area.charge);
}
