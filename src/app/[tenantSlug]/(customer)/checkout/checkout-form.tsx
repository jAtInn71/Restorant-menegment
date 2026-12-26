"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useText } from "@/components/language";
import { useCart } from "@/components/cart/use-cart";
import { submitOrder, type CheckoutState } from "@/app/[tenantSlug]/(customer)/checkout/actions";
import { CartTotals, type PricingRules } from "@/components/cart/cart-totals";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { toOrderLines, type CartItem } from "@/lib/cart";
import type { DeliveryArea } from "@/lib/delivery";
import { formatCurrency } from "@/lib/format";
import { fromPaise, toPaise } from "@/lib/money";
import { newRequestKey } from "@/lib/request-key";
import { submitWithoutReset } from "@/lib/submit-without-reset";

type CheckoutOutlet = { id: string; name: string; address: string | null; areas: DeliveryArea[] };

export function CheckoutForm({
  tenantSlug,
  tenant,
  tableName,
  contact,
  outlets,
}: {
  tenantSlug: string;
  tenant: PricingRules;
  /** Set when the guest scanned the code on a table. */
  tableName?: string;
  contact: { name: string; phone: string; address: string };
  outlets: CheckoutOutlet[];
}) {
  const { t, any } = useText();
  const router = useRouter();
  const [wanted, setWanted] = useState<"takeaway" | "delivery">("takeaway");
  const [outletId, setOutletId] = useState(outlets[0]?.id);
  const [areaId, setAreaId] = useState("");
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
  const areas = outlets.find((o) => o.id === outletId)?.areas ?? [];
  const orderType = tableName ? "dine_in" : wanted === "delivery" && areas.length > 0 ? "delivery" : "takeaway";
  const area = orderType === "delivery" ? areas.find((a) => a.id === areaId) : undefined;
  const food = items.reduce((sum, i) => sum + toPaise(i.price) * i.quantity, 0);
  const missing = area ? toPaise(area.minOrder) - food : 0;
  const errors = state?.fieldErrors && Object.fromEntries(Object.entries(state.fieldErrors).map(([field, text]) => [field, text && any(text)]));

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
      {tableName ? (
        <>
          <input type="hidden" name="orderType" value="dine_in" />
          <p className="text-lg font-semibold text-slate-900">{t("Your order for table {table}", { table: tableName })}</p>
        </>
      ) : (
        <>
          {outlets.length === 1 ? (
            <input type="hidden" name="outletId" value={outletId} />
          ) : (
            <FormField label={t("Outlet")} htmlFor="outletId" error={errors?.outletId}>
              <Select id="outletId" name="outletId" value={outletId} onChange={(e) => setOutletId(e.target.value)}>
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {[o.name, o.address].filter(Boolean).join(", ")}
                  </option>
                ))}
              </Select>
            </FormField>
          )}
          {areas.length > 0 ? (
            <FormField label={t("How do you want it?")} htmlFor="orderType">
              <Select id="orderType" name="orderType" value={orderType} onChange={(e) => setWanted(e.target.value as typeof wanted)}>
                <option value="takeaway">{t("I pick it up")}</option>
                <option value="delivery">{t("Bring it to me")}</option>
              </Select>
            </FormField>
          ) : (
            <input type="hidden" name="orderType" value="takeaway" />
          )}
          <p className="text-sm text-slate-500">
            {orderType === "takeaway" && `${t("You pick it up at the restaurant.")} `}
            {t("Sitting at a table? Scan the QR code on it to order there.")}
          </p>
        </>
      )}
      <FormField label={tableName ? t("Your name (optional)") : t("Your name")} htmlFor="guestName" error={errors?.guestName}>
        <Input id="guestName" name="guestName" required={!tableName} defaultValue={contact.name} autoComplete="name" />
      </FormField>
      <FormField label={tableName ? t("Phone number (optional)") : t("Phone number")} htmlFor="guestPhone" error={errors?.guestPhone}>
        <Input
          id="guestPhone"
          name="guestPhone"
          type="tel"
          required={!tableName}
          defaultValue={contact.phone}
          autoComplete="tel-national"
          placeholder="9876543210"
        />
      </FormField>
      {orderType === "delivery" && (
        <>
          <FormField label={t("Your area")} htmlFor="areaId" error={errors?.areaId}>
            <Select id="areaId" name="areaId" required value={area?.id ?? ""} onChange={(e) => setAreaId(e.target.value)}>
              <option value="" disabled>
                {t("Choose your area")}
              </option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
            {area && (
              <p className="mt-1 text-xs text-slate-500">
                {Number(area.charge) > 0 ? t("Delivery {price}", { price: formatCurrency(area.charge, tenant.currency) }) : t("Free delivery")}
                {area.freeFrom && Number(area.charge) > 0 && `, ${t("free from {price}", { price: formatCurrency(area.freeFrom, tenant.currency) })}`}
                {Number(area.minOrder) > 0 && `. ${t("Smallest order {price}", { price: formatCurrency(area.minOrder, tenant.currency) })}`}
              </p>
            )}
          </FormField>
          <FormField label={t("Full address")} htmlFor="address" error={errors?.address}>
            <Input
              id="address"
              name="address"
              required
              minLength={5}
              maxLength={300}
              defaultValue={contact.address}
              autoComplete="street-address"
              placeholder={t("House, street, landmark")}
            />
          </FormField>
        </>
      )}
      <div className="border-t border-slate-200 pt-4">
        <CartTotals items={items} tenant={tenant} area={area} />
      </div>
      {missing > 0 && (
        <p className="text-sm text-amber-800">
          {t("Add {price} more to order a delivery to {area}.", { price: formatCurrency(fromPaise(missing), tenant.currency), area: area!.name })}
        </p>
      )}
      {state?.error && (
        <p role="alert" className="text-sm text-red-600">
          {any(state.error)}
        </p>
      )}
      <SubmitButton pending={pending} size="lg" className="w-full" disabled={items.length === 0 || missing > 0}>
        {t("Place order")}
      </SubmitButton>
    </form>
  );
}
