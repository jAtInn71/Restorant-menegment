import { redirect } from "next/navigation";
import { submitCountAction } from "@/app/[tenantSlug]/staff/stock-actions";
import { CountRows } from "@/components/stock-rows";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { getStock } from "@/db/queries/stock";
import { getStockCounts } from "@/db/queries/stock-counts";
import { requirePermission } from "@/lib/tenant-context";

export default async function NewCountPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, outlet } = await requirePermission(tenantSlug, "manageStock");
  const [stock, counts] = await Promise.all([getStock(tenant.id, outlet.id), getStockCounts(outlet.id)]);
  if (counts.some((c) => c.count.status === "waiting")) redirect(`/${tenantSlug}/staff/counts`);
  const materials = stock.filter((m) => m.isActive || m.quantity !== 0);
  // Grouped by shelf, so the list follows the walk through the store.
  const places = [...new Set(materials.map((m) => m.storagePlace ?? "Other"))].sort((a, b) =>
    a === "Other" ? 1 : b === "Other" ? -1 : a.localeCompare(b),
  );
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Count stock"
        description="Best done before opening or after closing. The books are not shown, so the count stays honest."
      />
      {materials.length === 0 ? (
        <EmptyState title="No materials yet" />
      ) : (
        <Card className="max-w-3xl">
          <CardContent className="pt-5">
            <ActionForm action={submitCountAction.bind(null, tenantSlug, outlet.id)} submit="Hand in the count">
              <p className="text-sm text-slate-500">Leave a box empty if you did not count it. Write 0 if there is none left.</p>
              <CountRows
                groups={places.map((name) => ({
                  name,
                  materials: materials
                    .filter((m) => (m.storagePlace ?? "Other") === name)
                    .map(({ id, name: label, unit }) => ({ id, name: label, unit })),
                }))}
              />
              <FormField label="Note (optional)" htmlFor="note">
                <Input id="note" name="note" />
              </FormField>
            </ActionForm>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
