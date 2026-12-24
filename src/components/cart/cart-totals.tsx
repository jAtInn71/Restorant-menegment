import type { CartItem } from "@/lib/cart";
import { formatCurrency } from "@/lib/format";
import { calculateTotals, fromPaise } from "@/lib/money";

export type PricingRules = { currency: string; taxRate: string; pricesIncludeTax: boolean; roundOff: boolean };

/** Uses the same arithmetic as the server, so the total shown is the total charged. */
export function CartTotals({ items, tenant }: { items: CartItem[]; tenant: PricingRules }) {
  const totals = calculateTotals(
    items.map((i) => ({ price: i.price, quantity: i.quantity, taxRate: i.taxRate ?? tenant.taxRate })),
    tenant,
  );
  const rows: [string, number][] = [
    ["Subtotal", totals.subtotal],
    [tenant.pricesIncludeTax ? "Tax (included)" : "Tax", totals.tax],
    ...(totals.roundOff !== 0 ? [["Round off", totals.roundOff] as [string, number]] : []),
  ];
  return (
    <div className="space-y-1 text-sm">
      {rows.map(([label, paise]) => (
        <div key={label} className="flex justify-between text-slate-600">
          <span>{label}</span>
          <span>{formatCurrency(fromPaise(paise), tenant.currency)}</span>
        </div>
      ))}
      <div className="flex justify-between text-base font-semibold text-slate-900">
        <span>Total</span>
        <span>{formatCurrency(fromPaise(totals.total), tenant.currency)}</span>
      </div>
    </div>
  );
}
