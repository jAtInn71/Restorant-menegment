import { useText } from "@/components/language";
import type { CartItem } from "@/lib/cart";
import { deliveryCharge, type DeliveryArea } from "@/lib/delivery";
import { formatCurrency } from "@/lib/format";
import { calculateTotals, fromPaise } from "@/lib/money";

export type PricingRules = { currency: string; taxRate: string; pricesIncludeTax: boolean; roundOff: boolean };

/** Uses the same arithmetic as the server, so the total shown is the total charged. */
export function CartTotals({ items, tenant, area }: { items: CartItem[]; tenant: PricingRules; area?: DeliveryArea }) {
  const { t } = useText();
  const lines = items.map((i) => ({ price: i.price, quantity: i.quantity, taxRate: i.taxRate ?? tenant.taxRate }));
  const { subtotal } = calculateTotals(lines, tenant);
  const totals = calculateTotals(lines, {
    ...tenant,
    ...(area ? { delivery: { charge: fromPaise(deliveryCharge(area, subtotal)), taxRate: tenant.taxRate } } : {}),
  });
  const rows: [string, number][] = [
    [t("Subtotal"), totals.subtotal],
    ...(area ? [[t("Delivery"), totals.delivery] as [string, number]] : []),
    [tenant.pricesIncludeTax ? t("Tax (included)") : t("Tax"), totals.tax],
    ...(totals.roundOff !== 0 ? [[t("Round off"), totals.roundOff] as [string, number]] : []),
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
        <span>{t("Total")}</span>
        <span>{formatCurrency(fromPaise(totals.total), tenant.currency)}</span>
      </div>
    </div>
  );
}
