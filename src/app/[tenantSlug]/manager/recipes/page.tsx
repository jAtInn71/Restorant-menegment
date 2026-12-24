import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getDishCosts, type DishCost } from "@/db/queries/recipes";
import { formatCurrency } from "@/lib/format";
import { requirePermission } from "@/lib/tenant-context";
import { cn } from "@/lib/utils";

export default async function RecipesPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, outlet } = await requirePermission(tenantSlug, "recipes");
  const { dishes, addons } = await getDishCosts(tenant, outlet.id);
  const missing = dishes.filter((d) => !d.hasRecipe).sort((a, b) => b.sold - a.sold);
  const money = (amount: number) => formatCurrency(amount, tenant.currency);
  const known = (d: DishCost) => d.hasRecipe && d.unpriced.length === 0;
  const columns: DataTableColumn<DishCost>[] = [
    {
      header: "Name",
      cell: (d) => (
        <Link href={`/${tenantSlug}/manager/recipes/${d.kind}/${d.id}`} className="font-medium text-accent hover:underline">
          {d.name}
        </Link>
      ),
    },
    { header: "Price", cell: (d) => money(d.price) },
    { header: "Price without tax", cell: (d) => money(d.net) },
    {
      header: "Material cost",
      cell: (d) =>
        !d.hasRecipe ? (
          <Badge className="bg-amber-100 text-amber-800">No recipe</Badge>
        ) : d.unpriced.length > 0 ? (
          <span className="text-amber-700">Buy {d.unpriced.join(", ")} first</span>
        ) : (
          money(d.cost)
        ),
    },
    {
      header: "Profit",
      cell: (d) => (known(d) ? <span className={cn(d.profit < 0 && "font-semibold text-red-700")}>{money(d.profit)}</span> : "—"),
    },
    { header: "Food cost", cell: (d) => (known(d) && d.costPercent !== null ? `${d.costPercent.toFixed(1)}%` : "—") },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Recipes & profit"
        description={`For one serving, at today's average material cost in ${outlet.name}. Profit is before rent, salaries and gas.`}
      />
      {missing.length > 0 && (
        <p className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-800">
          {missing.length} {missing.length === 1 ? "dish has" : "dishes have"} no recipe. They can be sold, but stock does not go down.
          {missing[0].sold > 0 && ` Start with ${missing[0].name}: sold ${missing[0].sold} times in 30 days.`}
        </p>
      )}
      {dishes.length === 0 ? (
        <EmptyState title="No dishes yet" description="Add dishes to the menu first." />
      ) : (
        <DataTable rowKey={(d) => d.id} rows={dishes} columns={columns} />
      )}
      {addons.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-slate-900">Add-ons</h2>
          <p className="text-sm text-slate-500">Only add-ons that use something need a recipe. &quot;Less spicy&quot; does not.</p>
          <DataTable rowKey={(d) => d.id} rows={addons} columns={columns} />
        </section>
      )}
    </div>
  );
}
