import type { ReactNode } from "react";
import Link from "next/link";
import { saveBusinessAction, saveTaxAction, skipStepAction } from "@/app/[tenantSlug]/owner/setup/actions";
import { ActionForm } from "@/components/ui/action-form";
import { buttonVariants } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { getSetup } from "@/db/queries/setup";
import { requirePermission } from "@/lib/tenant-context";

export default async function SetupPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, account } = await requirePermission(tenantSlug, "administer");
  const { done, outlet, finished } = await getSetup(tenant);
  const go = (path: string, label: string) => (
    <Link href={`/${tenantSlug}/${path}`} className={buttonVariants("primary", "md", "self-start")}>
      {label}
    </Link>
  );
  const skip = (step: "tables" | "team", label: string) => (
    <ActionForm action={skipStepAction.bind(null, tenantSlug, step)} submit={label} variant="ghost" size="md" />
  );

  const steps: { key: keyof typeof done; title: string; text: string; body: ReactNode }[] = [
    {
      key: "business",
      title: "Business and first outlet",
      text: "Printed on every bill. More outlets can be added later.",
      body: (
        <ActionForm action={saveBusinessAction.bind(null, tenantSlug)} submit="Save">
          <FormField label="Address" htmlFor="address">
            <Input id="address" name="address" defaultValue={tenant.address ?? ""} required />
          </FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Phone" htmlFor="phone">
              <Input id="phone" name="phone" defaultValue={tenant.phone ?? ""} inputMode="tel" required />
            </FormField>
            <FormField label="Registered name (if different)" htmlFor="legalName">
              <Input id="legalName" name="legalName" defaultValue={tenant.legalName ?? ""} />
            </FormField>
            <FormField label="GSTIN (if you have one)" htmlFor="gstin">
              <Input id="gstin" name="gstin" defaultValue={outlet.gstin ?? ""} />
            </FormField>
            <FormField label="FSSAI number (if you have one)" htmlFor="fssaiNumber">
              <Input id="fssaiNumber" name="fssaiNumber" defaultValue={outlet.fssaiNumber ?? ""} inputMode="numeric" />
            </FormField>
          </div>
        </ActionForm>
      ),
    },
    {
      key: "tax",
      title: "Tax",
      text: "Many restaurants charge 5% GST. If you are not sure, ask your accountant. Single dishes can have their own rate.",
      body: (
        <ActionForm action={saveTaxAction.bind(null, tenantSlug)} submit="Save">
          <FormField label="Tax on dishes (%)" htmlFor="taxPercent">
            <Input
              id="taxPercent"
              name="taxPercent"
              inputMode="decimal"
              required
              className="w-28"
              defaultValue={done.tax ? String(Number((Number(tenant.taxRate) * 100).toFixed(2))) : "5"}
            />
          </FormField>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="pricesIncludeTax" defaultChecked={tenant.pricesIncludeTax} className="h-4 w-4" />
            My menu prices already include tax
          </label>
        </ActionForm>
      ),
    },
    {
      key: "menu",
      title: "Menu",
      text: "Start with your five best-selling dishes. You can add the rest any time.",
      body: go("owner/menu/new", "Add a dish"),
    },
    {
      key: "tables",
      title: "Tables",
      text: "So the team can see which table is free, waiting or needs a bill.",
      body: (
        <div className="flex flex-wrap gap-2">
          {go("owner/tables/new", "Add a table")}
          {skip("tables", "We only do takeaway")}
        </div>
      ),
    },
    {
      key: "team",
      title: "Team",
      text: "Everyone gets their own login and sees only what they need.",
      body: (
        <div className="flex flex-wrap gap-2">
          {go("owner/team", "Invite someone")}
          {skip("team", "I work alone for now")}
        </div>
      ),
    },
    {
      key: "order",
      title: "First order",
      text: "Take a test order, send it to the kitchen, make the bill and record a payment.",
      body: go("staff", "Take an order"),
    },
  ];
  const next = steps.find((s) => !done[s.key])?.key;

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <PageHeader
        title={finished ? "You are ready" : "Get your restaurant ready"}
        description={finished ? "Every step is done. You can change everything later." : `${Object.values(done).filter(Boolean).length} of ${steps.length} steps done`}
      />
      <ol className="flex flex-col gap-3">
        {steps.map((step, i) => (
          <li key={step.key}>
            <details open={step.key === next} className="rounded-[var(--radius-lg)] border border-slate-200 bg-white">
              <summary className="flex cursor-pointer items-center gap-3 p-4 font-medium">
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm ${
                    done[step.key] ? "bg-emerald-600 text-white" : "border border-slate-300 text-slate-600"
                  }`}
                >
                  {done[step.key] ? "✓" : i + 1}
                </span>
                {step.title}
                {done[step.key] && <span className="sr-only">done</span>}
              </summary>
              <div className="flex flex-col gap-4 px-4 pb-4 sm:pl-14">
                <p className="text-sm text-slate-600">{step.text}</p>
                {step.body}
              </div>
            </details>
          </li>
        ))}
      </ol>
      <p className="text-sm text-slate-600">
        Your web menu for guests:{" "}
        <Link href={`/${tenantSlug}/menu`} className="font-medium text-accent">
          /{tenantSlug}/menu
        </Link>
      </p>
      {finished && account.status === "trial" && go("owner/subscription", "Choose a plan")}
    </div>
  );
}
