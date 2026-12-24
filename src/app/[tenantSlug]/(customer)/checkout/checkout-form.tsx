"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useCart } from "@/components/cart/use-cart";
import { submitOrder, type CheckoutState } from "@/app/[tenantSlug]/(customer)/checkout/actions";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { formatCurrency } from "@/lib/format";

const initialState: CheckoutState = undefined;

export function CheckoutForm({
  tenantSlug,
  isLoggedIn,
  currency,
  tables,
}: {
  tenantSlug: string;
  isLoggedIn: boolean;
  currency: string;
  tables: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [orderType, setOrderType] = useState<"dine_in" | "takeaway">("dine_in");
  const { items, subtotal, clearCart } = useCart();
  const boundSubmit = submitOrder.bind(null, tenantSlug, items);
  const [state, formAction] = useActionState(boundSubmit, initialState);

  useEffect(() => {
    if (state?.orderId) {
      clearCart();
      router.push(`/${tenantSlug}/orders/${state.orderId}`);
    }
    // clearCart/router intentionally omitted — only re-run when the action produces a new orderId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.orderId]);

  return (
    <form action={formAction} className="mx-auto flex max-w-md flex-col gap-4">
      {!isLoggedIn && (
        <>
          <FormField label="Your name" htmlFor="guestName" error={state?.fieldErrors?.guestName}>
            <Input id="guestName" name="guestName" required />
          </FormField>
          <FormField label="Phone number" htmlFor="guestPhone" error={state?.fieldErrors?.guestPhone}>
            <Input id="guestPhone" name="guestPhone" required placeholder="9876543210" />
          </FormField>
        </>
      )}
      <FormField label="Order type" htmlFor="orderType">
        <select
          id="orderType"
          name="orderType"
          value={orderType}
          onChange={(e) => setOrderType(e.target.value as "dine_in" | "takeaway")}
          className="h-10 w-full rounded-[var(--radius-md)] border border-slate-300 bg-white px-3 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
        >
          <option value="dine_in">Dine-in</option>
          <option value="takeaway">Takeaway</option>
        </select>
      </FormField>
      {orderType === "dine_in" &&
        (tables.length > 0 ? (
          <FormField label="Table" htmlFor="tableId" error={state?.fieldErrors?.tableId}>
            <select
              id="tableId"
              name="tableId"
              className="h-10 w-full rounded-[var(--radius-md)] border border-slate-300 bg-white px-3 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            >
              {tables.map((table) => (
                <option key={table.id} value={table.id}>
                  {table.name}
                </option>
              ))}
            </select>
          </FormField>
        ) : (
          <FormField label="Table number (dine-in)" htmlFor="tableNumber" error={state?.fieldErrors?.tableNumber}>
            <Input id="tableNumber" name="tableNumber" />
          </FormField>
        ))}
      <div className="flex justify-between border-t border-slate-200 pt-4 text-base font-semibold text-slate-900">
        <span>Subtotal</span>
        <span>{formatCurrency(subtotal, currency)}</span>
      </div>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      <SubmitButton size="lg" className="w-full" disabled={items.length === 0}>
        Place order
      </SubmitButton>
    </form>
  );
}
