import { recordWasteAction, undoWasteAction } from "@/app/[tenantSlug]/staff/stock-actions";
import { WasteTarget } from "@/components/stock-rows";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { db } from "@/db";
import { getMaterialUnits } from "@/db/queries/materials";
import { getDishCosts } from "@/db/queries/recipes";
import { getMovements } from "@/db/queries/stock";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { CHOOSABLE_REASONS, formatQuantity, REASON_LABELS } from "@/lib/stock";
import { requirePermission } from "@/lib/tenant-context";

export default async function WastePage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, role, outlet } = await requirePermission(tenantSlug, "recordWaste");
  const [materials, { dishes }, rows] = await Promise.all([
    getMaterialUnits(db, tenant.id),
    getDishCosts(tenant, outlet.id),
    getMovements(outlet.id, { kinds: ["waste"], limit: 60 }),
  ]);
  const undone = new Set(rows.filter((r) => Number(r.movement.quantity) > 0).map((r) => r.movement.sourceId));
  // One entry for a dish covers several materials; the button belongs on its first row only.
  const first = new Set(
    rows.filter((r, i) => rows.findIndex((o) => o.movement.sourceId === r.movement.sourceId) === i).map((r) => r.movement.id),
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Waste" description={outlet.name} />
      <Card className="max-w-md">
        <CardHeader>
          <CardTitle>Write down waste</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm action={recordWasteAction.bind(null, tenantSlug, outlet.id)} submit="Save waste" successMessage="Saved">
            <WasteTarget
              materials={materials}
              dishes={dishes.filter((d) => d.hasRecipe).map((d) => ({ value: `${d.kind}:${d.id}`, name: d.name }))}
            />
            <FormField label="Reason" htmlFor="reason">
              <Select id="reason" name="reason" required defaultValue="">
                <option value="" disabled>
                  Choose…
                </option>
                {CHOOSABLE_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {REASON_LABELS[r]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Note (optional)" htmlFor="note">
              <Input id="note" name="note" />
            </FormField>
          </ActionForm>
          <p className="mt-3 text-xs text-slate-500">
            Dishes cancelled after cooking started are added here by themselves. Do not write them again.
          </p>
        </CardContent>
      </Card>
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-slate-900">Latest waste</h2>
        {rows.length === 0 ? (
          <p className="text-sm text-slate-500">None yet.</p>
        ) : (
          <DataTable
            rowKey={(r) => r.movement.id}
            rows={rows}
            columns={[
              { header: "When", cell: (r) => formatDateTime(r.movement.createdAt, tenant.timezone) },
              { header: "Material", cell: (r) => r.material },
              {
                header: "Quantity",
                cell: (r) =>
                  Number(r.movement.quantity) > 0
                    ? `${formatQuantity(r.movement.quantity, r.unit)} put back`
                    : formatQuantity(-Number(r.movement.quantity), r.unit),
              },
              ...(can(role, "viewStock")
                ? [{ header: "Cost", cell: (r: (typeof rows)[number]) => formatCurrency(-Number(r.movement.value), tenant.currency) }]
                : []),
              { header: "Reason", cell: (r) => (r.movement.reason ? REASON_LABELS[r.movement.reason] : "") },
              { header: "Note", cell: (r) => r.movement.note ?? "" },
              { header: "By", cell: (r) => r.userName ?? "—" },
              {
                header: "",
                cell: (r) =>
                  can(role, "approveStock") &&
                  r.movement.sourceId &&
                  first.has(r.movement.id) &&
                  !undone.has(r.movement.sourceId) && (
                    <ActionForm
                      action={undoWasteAction.bind(null, tenantSlug, outlet.id, r.movement.sourceId)}
                      submit="Undo"
                      variant="ghost"
                      size="sm"
                      confirm={`Undo "${r.movement.note}"? Everything it used goes back into stock.`}
                    />
                  ),
              },
            ]}
          />
        )}
      </section>
    </div>
  );
}
