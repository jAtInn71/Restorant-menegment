import Link from "next/link";
import { makeBatchAction, undoBatchAction } from "@/app/[tenantSlug]/staff/stock-actions";
import { ActionForm } from "@/components/ui/action-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { db } from "@/db";
import { getBatches, getPrepared } from "@/db/queries/central-kitchen";
import { getMaterialUnits } from "@/db/queries/materials";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { formatQuantity } from "@/lib/stock";
import { requirePermission } from "@/lib/tenant-context";

export default async function BatchesPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, role, outlet } = await requirePermission(tenantSlug, "makeBatches");
  const editable = can(role, "recipes");
  const [prepared, recent, all] = await Promise.all([
    getPrepared(tenant.id, outlet.id),
    getBatches(outlet.id, 30),
    editable ? getMaterialUnits(db, tenant.id) : [],
  ]);
  const others = all.filter((m) => !prepared.some((p) => p.material.id === m.id));
  const recipe = `/${tenantSlug}/staff/batches/recipe`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Kitchen batches" description={`Gravy, dough and other things ${outlet.name} makes for later`} />
      {prepared.length === 0 && (
        <p className="text-sm text-slate-600">
          Nothing yet. {editable ? "Choose a material below and write down what one batch of it takes." : "A manager can add what the kitchen makes itself."}
        </p>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {prepared.map((p) => (
          <Card key={p.material.id}>
            <CardHeader>
              <CardTitle>{p.material.name}</CardTitle>
              <p className="text-sm text-slate-500">{formatQuantity(p.quantity, p.material.unit)} in stock</p>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <p className="text-slate-600">
                {formatQuantity(p.batchSize, p.material.unit)} takes {p.lines.map((l) => `${formatQuantity(l.quantity, l.unit)} ${l.name}`).join(", ")}.
              </p>
              {p.short.length > 0 && <p className="text-amber-800">Not enough for one batch: {p.short.join(", ")}</p>}
              <ActionForm action={makeBatchAction.bind(null, tenantSlug, outlet.id, p.material.id)} submit="We made this" successMessage="Added to stock">
                <FormField label={`How much was made (${p.material.unit})`} htmlFor={`q-${p.material.id}`}>
                  <Input id={`q-${p.material.id}`} name="quantity" inputMode="decimal" defaultValue={p.batchSize} required />
                </FormField>
              </ActionForm>
              {editable && (
                <Link href={`${recipe}?material=${p.material.id}`} className={buttonVariants("ghost", "sm", "self-start")}>
                  Change recipe
                </Link>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
      {editable && others.length > 0 && (
        <form action={recipe} className="flex flex-wrap items-end gap-2">
          <FormField label="Another material the kitchen makes itself" htmlFor="material">
            <Select id="material" name="material" required defaultValue="">
              <option value="" disabled>
                Choose…
              </option>
              {others.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          </FormField>
          <Button type="submit" variant="outline">
            Write its recipe
          </Button>
          <Link href={`/${tenantSlug}/staff/stock/new`} className={buttonVariants("ghost", "md")}>
            Not in the list? Add material
          </Link>
        </form>
      )}
      {recent.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-slate-900">Last batches</h2>
          <DataTable
            rowKey={(r) => r.batch.id}
            rows={recent}
            columns={[
              { header: "When", cell: (r) => formatDateTime(r.batch.createdAt, tenant.timezone) },
              { header: "What", cell: (r) => `${formatQuantity(r.batch.quantity, r.unit)} ${r.name}` },
              ...(can(role, "viewStock")
                ? [{ header: "Cost", cell: (r: (typeof recent)[number]) => formatCurrency(r.batch.cost, tenant.currency) }]
                : []),
              { header: "By", cell: (r) => r.madeBy ?? "—" },
              {
                header: "",
                cell: (r) =>
                  r.batch.undoneAt ? (
                    "Undone"
                  ) : can(role, "approveStock") ? (
                    <ActionForm action={undoBatchAction.bind(null, tenantSlug, outlet.id, r.batch.id)} submit="Undo" variant="ghost" size="sm" confirm="Undo this batch? Everything it took goes back to stock." />
                  ) : null,
              },
            ]}
          />
        </section>
      )}
    </div>
  );
}
