import { notFound } from "next/navigation";
import { removeBatchRecipeAction, saveBatchRecipeAction } from "@/app/[tenantSlug]/staff/stock-actions";
import { MaterialRows } from "@/components/stock-rows";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { db } from "@/db";
import { getPrepared } from "@/db/queries/central-kitchen";
import { getMaterialUnits } from "@/db/queries/materials";
import { requirePermission } from "@/lib/tenant-context";

export default async function BatchRecipePage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ material?: string }>;
}) {
  const { tenantSlug } = await params;
  const { material: materialId } = await searchParams;
  const { tenant, outlet } = await requirePermission(tenantSlug, "recipes");
  const [materials, prepared] = await Promise.all([getMaterialUnits(db, tenant.id), getPrepared(tenant.id, outlet.id)]);
  const output = materials.find((m) => m.id === materialId);
  if (!output) notFound();
  const current = prepared.find((p) => p.material.id === output.id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={`Batch recipe: ${output.name}`} description="The same for all outlets. Batches already made do not change." />
      <Card>
        <CardContent className="flex flex-col gap-4 p-5">
          <ActionForm action={saveBatchRecipeAction.bind(null, tenantSlug, outlet.id, output.id)} submit="Save recipe">
            <FormField label={`One batch gives (${output.unit})`} htmlFor="batchSize">
              <Input id="batchSize" name="batchSize" inputMode="decimal" defaultValue={current?.batchSize} className="sm:max-w-40" required />
            </FormField>
            <MaterialRows
              name="lines"
              materials={materials.filter((m) => m.id !== output.id)}
              fields={["quantity"]}
              builtInUnits
              initial={current?.lines.map((l) => ({ materialId: l.materialId, unit: l.unit, quantity: String(Number(l.quantity)) }))}
            />
          </ActionForm>
          {current && (
            <ActionForm
              action={removeBatchRecipeAction.bind(null, tenantSlug, outlet.id, output.id)}
              submit="We no longer make this"
              variant="ghost"
              size="sm"
              confirm={`Remove the batch recipe of ${output.name}? The material and its stock stay.`}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
