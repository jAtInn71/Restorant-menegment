import { savePlanAction } from "@/app/admin/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DetailsPanel } from "@/components/ui/details-panel";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { countByPlan } from "@/db/queries/admin";
import { getPlans, type Plan } from "@/db/queries/subscriptions";
import { formatCurrency } from "@/lib/format";
import { MODULE_LABELS, MODULES } from "@/lib/platform";
import { requirePlatform } from "@/lib/platform-context";

function PlanForm({ plan }: { plan?: Plan }) {
  const id = plan?.id ?? "new";
  const field = (name: keyof Plan, label: string, hint?: string, required = false) => (
    <FormField label={label} htmlFor={`${id}-${name}`}>
      <Input id={`${id}-${name}`} name={name} defaultValue={String(plan?.[name] ?? "")} placeholder={hint} required={required} />
    </FormField>
  );
  return (
    <ActionForm action={savePlanAction.bind(null, plan?.id ?? null)} submit={plan ? "Save" : "Add"} size="sm" successMessage="Saved">
      <div className="grid gap-3 sm:grid-cols-3">
        {field("name", "Name", undefined, true)}
        {field("monthlyPrice", "Price a month, before GST", "on request")}
        {field("yearlyPrice", "Price a year, before GST", "not offered")}
        {field("maxOutlets", "Outlets", "no limit")}
        {field("maxStaff", "People", "no limit")}
        {field("maxOrders", "Orders a month", "no limit")}
        {field("rank", "Order (bigger plan, higher number)", "1", true)}
      </div>
      {field("description", "One line about it")}
      {MODULES.map((module) => (
        <label key={module} className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="modules" value={module} defaultChecked={plan?.modules.includes(module)} className="h-4 w-4" />
          {MODULE_LABELS[module]}
        </label>
      ))}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="isPublic" defaultChecked={plan?.isPublic} className="h-4 w-4" />
        Show on the website and let restaurants choose it
      </label>
    </ActionForm>
  );
}

export default async function PlansAdminPage() {
  await requirePlatform("billing");
  const [plans, counts] = [await getPlans(), await countByPlan()];
  return (
    <div className="flex max-w-4xl flex-col gap-5">
      <PageHeader
        title="Plans"
        description="A new price counts from the next invoice of every restaurant on that plan, except where you agreed another price. New limits count at once."
      />
      {plans.map((plan) => (
        <Card key={plan.id}>
          <CardHeader>
            <CardTitle>
              {plan.name}
              <span className="font-normal text-slate-500">
                {" "}
                {plan.monthlyPrice === null ? "price on request" : `${formatCurrency(plan.monthlyPrice)} a month`},{" "}
                {counts.find((c) => c.planId === plan.id)?.n ?? 0} restaurants{!plan.isPublic && ", hidden"}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <DetailsPanel label="Change">
              <PlanForm plan={plan} />
            </DetailsPanel>
          </CardContent>
        </Card>
      ))}
      <DetailsPanel label="Add a plan">
        <PlanForm />
      </DetailsPanel>
    </div>
  );
}
