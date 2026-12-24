"use client";

import Link from "next/link";
import { useCart } from "@/components/cart/use-cart";
import { QuantityStepper } from "@/components/ui/quantity-stepper";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";

export function CartView({
  tenantSlug,
  taxRate,
  currency,
}: {
  tenantSlug: string;
  taxRate: number;
  currency: string;
}) {
  const { items, updateQuantity, removeItem, subtotal, clearCart } = useCart();
  const tax = Math.round(subtotal * taxRate * 100) / 100;
  const total = subtotal + tax;

  if (items.length === 0) {
    return (
      <EmptyState
        title="Your cart is empty"
        description="Add some dishes from the menu to get started."
        action={
          <Link href={`/${tenantSlug}/menu`} className={buttonVariants("primary", "md")}>
            Browse menu
          </Link>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Your cart"
        actions={
          <Button variant="ghost" size="sm" onClick={clearCart}>
            Clear cart
          </Button>
        }
      />
      <div className="flex flex-col divide-y divide-slate-100 rounded-[var(--radius-lg)] border border-slate-200 bg-white">
        {items.map((item) => (
          <div key={item.menuItemId} className="flex items-center justify-between gap-4 p-4">
            <div>
              <p className="font-medium text-slate-900">{item.name}</p>
              <p className="text-sm text-slate-500">{formatCurrency(item.price, currency)}</p>
            </div>
            <div className="flex items-center gap-4">
              <QuantityStepper quantity={item.quantity} onChange={(next) => updateQuantity(item.menuItemId, next)} />
              <Button variant="ghost" size="sm" onClick={() => removeItem(item.menuItemId)}>
                Remove
              </Button>
            </div>
          </div>
        ))}
      </div>
      <div className="ml-auto w-full max-w-xs space-y-1 text-sm">
        <div className="flex justify-between text-slate-600">
          <span>Subtotal</span>
          <span>{formatCurrency(subtotal, currency)}</span>
        </div>
        <div className="flex justify-between text-slate-600">
          <span>Tax</span>
          <span>{formatCurrency(tax, currency)}</span>
        </div>
        <div className="flex justify-between text-base font-semibold text-slate-900">
          <span>Total</span>
          <span>{formatCurrency(total, currency)}</span>
        </div>
        <Link href={`/${tenantSlug}/checkout`} className={cn(buttonVariants("primary", "lg"), "mt-4 w-full")}>
          Proceed to checkout
        </Link>
      </div>
    </div>
  );
}
