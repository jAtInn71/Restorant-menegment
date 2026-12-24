"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useCart } from "@/components/cart/use-cart";
import { submitOrder, type CheckoutState } from "@/app/[tenantSlug]/(customer)/checkout/actions";
import { CartTotals, type PricingRules } from "@/components/cart/cart-totals";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { toOrderLines, type CartItem } from "@/lib/cart";
import { newRequestKey } from "@/lib/request-key";
import { submitWithoutReset } from "@/lib/submit-without-reset";

type CheckoutOutlet = { id: string; name: string; address: string | null; tables: { id: string; name: string }[] };

export function CheckoutForm({
  tenantSlug,
  isLoggedIn,
  tenant,
  outlets,
}: {
  tenantSlug: string;
  isLoggedIn: boolean;
  tenant: PricingRules;
  outlets: CheckoutOutlet[];
}) {
  const router = useRouter();
  const [orderType, setOrderType] = useState<"dine_in" | "takeaway">("dine_in");
  const [outletId, setOutletId] = useState(outlets[0].id);
  const { items, clearCart } = useCart();
  // Retrying the same cart after a lost connection must not place it twice.
  const attempt = useRef<{ items: CartItem[]; key: string }>(undefined);
  const [state, formAction, pending] = useActionState(
    async (_prev: CheckoutState, formData: FormData): Promise<CheckoutState> => {
      if (attempt.current?.items !== items) attempt.current = { items, key: newRequestKey() };
      try {
        return await submitOrder(tenantSlug, toOrderLines(items), attempt.current.key, formData);
      } catch (err) {
        unstable_rethrow(err);
        return { error: "Could not place your order. Check your connection and try again." };
      }
    },
    undefined,
  );
  const tables = outlets.find((o) => o.id === outletId)?.tables ?? [];

  useEffect(() => {
    if (state?.orderId) {
      clearCart();
      router.push(`/${tenantSlug}/orders/${state.orderId}`);
    }
    // clearCart/router intentionally omitted — only re-run when the action produces a new orderId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.orderId]);

  return (
    <form onSubmit={submitWithoutReset(formAction)} className="mx-auto flex max-w-md flex-col gap-4">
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
      {outlets.length === 1 ? (
        <input type="hidden" name="outletId" value={outletId} />
      ) : (
        <FormField label="Outlet" htmlFor="outletId" error={state?.fieldErrors?.outletId}>
          <Select id="outletId" name="outletId" value={outletId} onChange={(e) => setOutletId(e.target.value)}>
            {outlets.map((o) => (
              <option key={o.id} value={o.id}>
                {[o.name, o.address].filter(Boolean).join(", ")}
              </option>
            ))}
          </Select>
        </FormField>
      )}
      <FormField label="Order type" htmlFor="orderType">
        <Select
          id="orderType"
          name="orderType"
          value={orderType}
          onChange={(e) => setOrderType(e.target.value as "dine_in" | "takeaway")}
        >
          <option value="dine_in">Dine-in</option>
          <option value="takeaway">Takeaway</option>
        </Select>
      </FormField>
      {orderType === "dine_in" &&
        (tables.length > 0 ? (
          <FormField label="Table" htmlFor="tableId" error={state?.fieldErrors?.tableId}>
            <Select key={outletId} id="tableId" name="tableId">
              {tables.map((table) => (
                <option key={table.id} value={table.id}>
                  {table.name}
                </option>
              ))}
            </Select>
          </FormField>
        ) : (
          <FormField label="Table number (dine-in)" htmlFor="tableNumber" error={state?.fieldErrors?.tableNumber}>
            <Input id="tableNumber" name="tableNumber" />
          </FormField>
        ))}
      <div className="border-t border-slate-200 pt-4">
        <CartTotals items={items} tenant={tenant} />
      </div>
      {state?.error && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}
      <SubmitButton pending={pending} size="lg" className="w-full" disabled={items.length === 0}>
        Place order
      </SubmitButton>
    </form>
  );
}
