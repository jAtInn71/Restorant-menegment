import Link from "next/link";
import { notFound } from "next/navigation";
import { MaterialFields } from "@/app/[tenantSlug]/staff/stock/material-fields";
import { openingStockAction, saveMaterialAction, stockLevelsAction } from "@/app/[tenantSlug]/staff/stock-actions";
import { MovementTable } from "@/components/movement-table";
import { ActionForm } from "@/components/ui/action-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DetailsPanel } from "@/components/ui/details-panel";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { getMaterial } from "@/db/queries/materials";
import { getMovements, getStock } from "@/db/queries/stock";
import { formatCurrency } from "@/lib/format";
import { can } from "@/lib/permissions";
import { formatQuantity } from "@/lib/stock";
import { requirePermission } from "@/lib/tenant-context";
import { isUuid } from "@/lib/utils";

const PAGE = 50;

export default async function MaterialPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string; materialId: string }>;
  searchParams: Promise<{ before?: string }>;
}) {
  const { tenantSlug, materialId } = await params;
  const { before } = await searchParams;
  const { tenant, role, outlet } = await requirePermission(tenantSlug, "viewStock");
  const found = isUuid(materialId) ? await getMaterial(tenant.id, materialId) : null;
  if (!found) notFound();
  const { material, packs, inUse } = found;
  const [all, movements, [started]] = await Promise.all([
    getStock(tenant.id, outlet.id),
    getMovements(outlet.id, {
      materialId,
      before: /^\d{1,15}$/.test(before ?? "") ? Number(before) : undefined,
      limit: PAGE + 1,
    }),
    getMovements(outlet.id, { materialId, kinds: ["opening", "purchase", "count", "transfer_in", "made"], limit: 1 }),
  ]);
  const stock = all.find((m) => m.id === materialId)!;
  const shown = movements.slice(0, PAGE);
  const money = (amount: number) => formatCurrency(amount, tenant.currency);
  const base = `/${tenantSlug}/staff/stock`;
  const canManage = can(role, "manageStock");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={material.name}
        description={[outlet.name, material.category, material.storagePlace].filter(Boolean).join(" · ")}
        actions={
          <Link href={base} className={buttonVariants("outline", "sm")}>
            All stock
          </Link>
        }
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="In stock" value={formatQuantity(stock.quantity, material.unit)} />
        <StatCard label="Average cost" value={stock.unitCost > 0 ? `${money(stock.unitCost)} / ${material.unit}` : "Not known"} />
        <StatCard label="Value" value={money(stock.value)} />
      </div>

      {canManage && (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
          {!started && (
            <Card>
              <CardHeader>
                <CardTitle>Opening stock</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="mb-3 text-sm text-slate-500">What is on the shelf today, before you start. You can enter this once.</p>
                <ActionForm action={openingStockAction.bind(null, tenantSlug, outlet.id, materialId)} submit="Save opening stock">
                  <div className="grid grid-cols-2 gap-3">
                    <FormField label={`Quantity (${material.unit})`} htmlFor="quantity">
                      <Input id="quantity" name="quantity" inputMode="decimal" required />
                    </FormField>
                    <FormField label={`Cost per ${material.unit}`} htmlFor="unitCost">
                      <Input id="unitCost" name="unitCost" inputMode="decimal" required />
                    </FormField>
                  </div>
                </ActionForm>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Low-stock alert at {outlet.name}</CardTitle>
            </CardHeader>
            <CardContent>
              <ActionForm
                action={stockLevelsAction.bind(null, tenantSlug, outlet.id, materialId)}
                submit="Save"
                successMessage="Saved"
              >
                <div className="grid grid-cols-2 gap-3">
                  <FormField label={`Warn at or below (${material.unit})`} htmlFor="minStock">
                    <Input id="minStock" name="minStock" inputMode="decimal" defaultValue={stock.minStock || ""} />
                  </FormField>
                  <FormField label={`Usually order (${material.unit})`} htmlFor="reorderQuantity">
                    <Input id="reorderQuantity" name="reorderQuantity" inputMode="decimal" defaultValue={stock.reorderQuantity || ""} />
                  </FormField>
                </div>
              </ActionForm>
            </CardContent>
          </Card>
          <DetailsPanel label="Change this material">
            <ActionForm
              action={saveMaterialAction.bind(null, tenantSlug, outlet.id, materialId)}
              submit="Save material"
              successMessage="Saved"
            >
              <MaterialFields
                material={material}
                packs={packs}
                inUse={inUse}
                categories={[...new Set(all.flatMap((m) => m.category ?? []))]}
              />
            </ActionForm>
          </DetailsPanel>
        </div>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-slate-900">Every change, newest first</h2>
        {shown.length === 0 ? (
          <p className="text-sm text-slate-500">Nothing yet.</p>
        ) : (
          <MovementTable rows={shown} currency={tenant.currency} timeZone={tenant.timezone} />
        )}
        {movements.length > PAGE && (
          <Link
            href={`${base}/${materialId}?before=${shown.at(-1)!.movement.seq}`}
            className={buttonVariants("outline", "sm", "self-start")}
          >
            Older
          </Link>
        )}
      </section>
    </div>
  );
}
