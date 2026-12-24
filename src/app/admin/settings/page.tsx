import { saveSettingsAction } from "@/app/admin/actions";
import { ActionForm } from "@/components/ui/action-form";
import { FormField } from "@/components/ui/form-field";
import { Input, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { getPlatformSettings, type PlatformSettings } from "@/db/queries/platform";
import { requirePlatform } from "@/lib/platform-context";
import { STATE_LIST } from "@/lib/states";

export default async function SettingsAdminPage() {
  await requirePlatform("manage");
  const settings = await getPlatformSettings();
  const field = (name: keyof PlatformSettings, label: string, hint?: string) => (
    <FormField label={label} htmlFor={name}>
      <Input id={name} name={name} defaultValue={String(settings[name] ?? "")} />
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </FormField>
  );
  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <PageHeader title="Settings" description="Your own company, as printed on the invoices to restaurants. Paid invoices never change." />
      <ActionForm action={saveSettingsAction} submit="Save" successMessage="Saved">
        <div className="grid gap-4 sm:grid-cols-2">
          {field("productName", "Name of the product", "On the website and in mails")}
          {field("legalName", "Registered company name")}
          {field("address", "Company address")}
          <FormField label="State" htmlFor="stateCode">
            <Select id="stateCode" name="stateCode" defaultValue={settings.stateCode ?? ""}>
              <option value="">Not chosen</option>
              {STATE_LIST.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </Select>
          </FormField>
          {field("gstin", "GSTIN", "Empty: no GST is charged. Ask your accountant when you must register")}
          <FormField label="GST (%)" htmlFor="gstPercent">
            <Input id="gstPercent" name="gstPercent" inputMode="decimal" defaultValue={String(Number((Number(settings.gstRate) * 100).toFixed(2)))} />
          </FormField>
          {field("sacCode", "SAC code", "Let your accountant confirm it")}
          {field("invoicePrefix", "Letters before the invoice number")}
          {field("supportEmail", "Email for customers", "Demo requests are sent here too")}
          {field("supportPhone", "Phone for customers")}
          {field("trialDays", "Free trial, days", "For new restaurants")}
          {field("graceDays", "Days to pay late before read-only")}
        </div>
        <FormField label="Bank details for payment by transfer" htmlFor="bankDetails">
          <Textarea id="bankDetails" name="bankDetails" rows={4} defaultValue={settings.bankDetails ?? ""} />
        </FormField>
      </ActionForm>
    </div>
  );
}
