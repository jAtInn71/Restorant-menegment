"use client";

import Link from "next/link";
import { useText } from "@/components/language";
import { useCart } from "@/components/cart/use-cart";
import { QuantityStepper } from "@/components/ui/quantity-stepper";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { formatCurrency } from "@/lib/format";
import { lineKey } from "@/lib/cart";
import { CartTotals, type PricingRules } from "@/components/cart/cart-totals";
import { cn } from "@/lib/utils";

export function CartView({
  tenantSlug,
  tenant,
}: {
  tenantSlug: string;
  tenant: PricingRules;
}) {
  const { t } = useText();
  const { items, updateQuantity, clearCart } = useCart();

  if (items.length === 0) {
    return (
      <EmptyState
        title={t("Your cart is empty")}
        description={t("Add some dishes from the menu to get started.")}
        action={
          <Link href={`/${tenantSlug}/menu`} className={buttonVariants("primary", "md")}>
            {t("Browse menu")}
          </Link>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("Your cart")}
        actions={
          <Button variant="ghost" size="sm" onClick={clearCart}>
            {t("Clear cart")}
          </Button>
        }
      />
      <div className="card-shadow flex flex-col divide-y divide-slate-100 rounded-[var(--radius-lg)] border border-slate-200 bg-white">
        {items.map((item) => (
          <div key={lineKey(item)} className="flex items-center justify-between gap-4 p-4">
            <div>
              <p className="font-medium text-slate-900">{item.name}</p>
              <p className="text-sm text-slate-500">{formatCurrency(item.price, tenant.currency)}</p>
              {item.details && <p className="text-sm text-slate-500">{item.details}</p>}
              {item.note && <p className="text-sm text-amber-700">{item.note}</p>}
            </div>
            <div className="flex items-center gap-4">
              <QuantityStepper quantity={item.quantity} onChange={(next) => updateQuantity(lineKey(item), next)} />
              <Button variant="ghost" size="sm" onClick={() => updateQuantity(lineKey(item), 0)}>
                {t("Remove")}
              </Button>
            </div>
          </div>
        ))}
      </div>
      <div className="ml-auto w-full max-w-xs space-y-1 text-sm">
        <CartTotals items={items} tenant={tenant} />
        <Link href={`/${tenantSlug}/checkout`} className={cn(buttonVariants("primary", "lg"), "mt-4 w-full")}>
          {t("Proceed to checkout")}
        </Link>
      </div>
    </div>
  );
}
