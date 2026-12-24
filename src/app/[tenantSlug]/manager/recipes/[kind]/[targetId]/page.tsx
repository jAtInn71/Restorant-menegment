import Link from "next/link";
import { notFound } from "next/navigation";
import { saveRecipeAction } from "@/app/[tenantSlug]/staff/stock-actions";
import { MaterialRows } from "@/components/stock-rows";
import { ActionForm } from "@/components/ui/action-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { db } from "@/db";
import { getMaterialUnits } from "@/db/queries/materials";
import { getDishCosts, getRecipe, RECIPE_KINDS, type RecipeKind } from "@/db/queries/recipes";
import { formatCurrency } from "@/lib/format";
import { requirePermission } from "@/lib/tenant-context";
import { isUuid } from "@/lib/utils";

export default async function RecipePage({
  params,
}: {
  params: Promise<{ tenantSlug: string; kind: string; targetId: string }>;
}) {
  const { tenantSlug, kind, targetId } = await params;
  const { tenant, outlet } = await requirePermission(tenantSlug, "recipes");
  if (!RECIPE_KINDS.includes(kind as RecipeKind) || !isUuid(targetId)) notFound();
  const recipe = await getRecipe(tenant.id, kind as RecipeKind, targetId);
  if (!recipe) notFound();
  const [inUse, own, { dishes, addons }] = await Promise.all([
    getMaterialUnits(db, tenant.id),
    // Includes materials that were switched off, so their row still shows a name.
    getMaterialUnits(db, tenant.id, recipe.lines.map((l) => l.materialId)),
    getDishCosts(tenant, outlet.id),
  ]);
  const materials = [...inUse, ...own.filter((m) => !inUse.some((u) => u.id === m.id))];
  const cost = [...dishes, ...addons].find((d) => d.id === targetId)!;
  const money = (amount: number) => formatCurrency(amount, tenant.currency);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Recipe: ${recipe.name}`}
        description="What one serving uses. Write the amount you take from the shelf, before peeling and cutting."
        actions={
          <Link href={`/${tenantSlug}/manager/recipes`} className={buttonVariants("outline", "sm")}>
            All recipes
          </Link>
        }
      />
      {cost.hasRecipe && (
        <div className="grid gap-4 sm:grid-cols-4">
          <StatCard label="Price without tax" value={money(cost.net)} />
          <StatCard label="Material cost" value={money(cost.cost)} />
          <StatCard label="Profit" value={money(cost.profit)} />
          <StatCard label="Food cost" value={cost.costPercent === null ? "—" : `${cost.costPercent.toFixed(1)}%`} />
        </div>
      )}
      {cost.unpriced.length > 0 && (
        <p className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-800">
          The real cost is higher: {cost.unpriced.join(", ")} {cost.unpriced.length === 1 ? "has" : "have"} never been bought at{" "}
          {outlet.name}, so the price is not known.
        </p>
      )}
      <Card className="max-w-2xl">
        <CardContent className="pt-5">
          {materials.length === 0 ? (
            <p className="text-sm text-slate-500">
              Add your materials under{" "}
              <Link href={`/${tenantSlug}/staff/stock`} className="text-accent hover:underline">
                Stock
              </Link>{" "}
              first.
            </p>
          ) : (
            <ActionForm
              action={saveRecipeAction.bind(null, tenantSlug, outlet.id, kind as RecipeKind, targetId)}
              submit="Save recipe"
              successMessage="Saved"
            >
              <MaterialRows
                name="lines"
                materials={materials}
                fields={["quantity"]}
                builtInUnits
                initial={recipe.lines.map((l) => ({ materialId: l.materialId, unit: l.unit, quantity: String(Number(l.quantity)) }))}
              />
            </ActionForm>
          )}
          <p className="mt-3 text-xs text-slate-500">
            Changes count from the next dish the kitchen starts. Past orders keep the cost they had.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
