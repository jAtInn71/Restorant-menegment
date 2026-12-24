"use client";

import { useActionState, useState } from "react";
import { saveSettings } from "@/app/[tenantSlug]/owner/settings/actions";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormActionState } from "@/lib/action-state";
import { submitWithoutReset } from "@/lib/submit-without-reset";

export type SettingsValues = {
  name: string;
  address: string;
  phone: string;
  brandColor: string;
  taxPercent: string;
  timezone: string;
  legalName: string;
  billFooter: string;
  cashierDiscountLimit: string;
  managerPurchaseLimit: string;
  pricesIncludeTax: boolean;
  roundOff: boolean;
};
type TextField = Exclude<keyof SettingsValues, "pricesIncludeTax" | "roundOff">;

export function SettingsForm({
  tenantSlug,
  timeZones,
  initial,
}: {
  tenantSlug: string;
  timeZones: string[];
  initial: SettingsValues;
}) {
  const [state, formAction, pending] = useActionState<FormActionState, FormData>(
    saveSettings.bind(null, tenantSlug),
    undefined,
  );
  const [values, setValues] = useState(initial);
  const field = (name: TextField) => ({
    id: name,
    name,
    value: values[name],
    onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [name]: e.target.value })),
  });
  const errors = state?.fieldErrors;

  return (
    <form onSubmit={submitWithoutReset(formAction)} className="flex flex-col gap-4">
      <FormField label="Restaurant name" htmlFor="name" error={errors?.name}>
        <Input {...field("name")} required />
      </FormField>
      <FormField label="Address" htmlFor="address" error={errors?.address}>
        <Input {...field("address")} />
      </FormField>
      <FormField label="Phone" htmlFor="phone" error={errors?.phone}>
        <Input {...field("phone")} inputMode="tel" placeholder="9876543210" />
      </FormField>
      <FormField label="Tax (%)" htmlFor="taxPercent" error={errors?.taxPercent}>
        <Input {...field("taxPercent")} inputMode="decimal" required />
        <p className="mt-1 text-xs text-slate-500">Used for every dish without its own tax. Open orders do not change.</p>
      </FormField>
      <Check name="pricesIncludeTax" label="Menu prices already include tax" defaultChecked={initial.pricesIncludeTax} />
      <Check name="roundOff" label="Round bill totals to the nearest rupee" defaultChecked={initial.roundOff} />
      <FormField
        label="Largest discount a cashier may give (%)"
        htmlFor="cashierDiscountLimit"
        error={errors?.cashierDiscountLimit}
      >
        <Input {...field("cashierDiscountLimit")} type="number" min={0} max={100} required />
      </FormField>
      <FormField
        label="Largest purchase order a manager may approve (₹)"
        htmlFor="managerPurchaseLimit"
        error={errors?.managerPurchaseLimit}
      >
        <Input {...field("managerPurchaseLimit")} inputMode="decimal" required />
        <p className="mt-1 text-xs text-slate-500">Only an owner can approve more than this.</p>
      </FormField>
      <FormField label="Registered business name (if different)" htmlFor="legalName" error={errors?.legalName}>
        <Input {...field("legalName")} />
      </FormField>
      <FormField label="Message at the bottom of bills" htmlFor="billFooter" error={errors?.billFooter}>
        <Input {...field("billFooter")} placeholder="Thank you, visit again!" />
      </FormField>
      <FormField label="Time zone" htmlFor="timezone" error={errors?.timezone}>
        <Select {...field("timezone")}>
          {timeZones.map((tz) => (
            <option key={tz}>{tz}</option>
          ))}
        </Select>
        <p className="mt-1 text-xs text-slate-500">Decides when a new day starts in your sales reports.</p>
      </FormField>
      <FormField label="Brand colour" htmlFor="brandColor" error={errors?.brandColor}>
        <Input {...field("brandColor")} type="color" className="h-10 w-16 p-1" />
      </FormField>
      {state?.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
      <div className="flex items-center gap-3">
        <SubmitButton pending={pending}>Save settings</SubmitButton>
        <p role="status" className="text-sm text-emerald-700">
          {state?.ok && !pending && "Saved"}
        </p>
      </div>
    </form>
  );
}

function Check({ name, label, defaultChecked }: { name: string; label: string; defaultChecked: boolean }) {
  return (
    <label className="flex items-center gap-2 text-sm text-slate-700">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="h-4 w-4 rounded border-slate-300" />
      {label}
    </label>
  );
}
