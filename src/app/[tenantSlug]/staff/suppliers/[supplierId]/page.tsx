import { notFound } from "next/navigation";
import { PurchaseOrderTable, ReceiptTable } from "@/app/[tenantSlug]/staff/purchases/purchase-tables";
import { saveSupplierAction } from "@/app/[tenantSlug]/staff/stock-actions";
import { ConnectionCard } from "@/app/[tenantSlug]/staff/suppliers/[supplierId]/connection-card";
import { SupplierFields } from "@/app/[tenantSlug]/staff/suppliers/supplier-fields";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { db } from "@/db";
import { getMaterialUnits } from "@/db/queries/materials";
import { getPurchaseOrders, getReceipts, getSupplier } from "@/db/queries/purchases";
import { formatCurrency } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/tenant-context";
import { isUuid } from "@/lib/utils";

export default async function SupplierPage({ params }: { params: Promise<{ tenantSlug: string; supplierId: string }> }) {
  const { tenantSlug, supplierId } = await params;
  const { tenant, role, outlet } = await requirePermission(tenantSlug, "viewStock");
  const found = isUuid(supplierId) ? await getSupplier(tenant.id, supplierId) : null;
  if (!found) notFound();
  const { supplier, items } = found;
  const [inUse, own, orders, receipts] = await Promise.all([
    getMaterialUnits(db, tenant.id),
    // Includes materials that were switched off, so their row still shows a name.
    getMaterialUnits(db, tenant.id, items.map((i) => i.line.materialId)),
    getPurchaseOrders(outlet.id, { supplierId, limit: 10 }),
    getReceipts(outlet.id, { supplierId, limit: 10 }),
  ]);
  const materials = [...inUse, ...own.filter((m) => !inUse.some((u) => u.id === m.id))];
  const tables = { base: `/${tenantSlug}/staff/purchases`, currency: tenant.currency, timeZone: tenant.timezone };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={supplier.name} description="Supplier" />
      <Card className="max-w-2xl">
        <CardContent className="pt-5">
          {can(role, "manageStock") ? (
            <ActionForm
              action={saveSupplierAction.bind(null, tenantSlug, outlet.id, supplierId)}
              submit="Save supplier"
              successMessage="Saved"
            >
              <SupplierFields supplier={supplier} items={items} materials={materials} />
            </ActionForm>
          ) : (
            <div className="flex flex-col gap-3 text-sm text-slate-700">
              <p>{[supplier.contactName, supplier.phone, supplier.email, supplier.gstin, supplier.address].filter(Boolean).join(" · ") || "No contact details"}</p>
              <DataTable
                rowKey={(i) => i.line.materialId}
                rows={items}
                columns={[
                  { header: "Material", cell: (i) => i.material },
                  { header: "Price", cell: (i) => `${formatCurrency(i.line.price, tenant.currency)} / ${i.line.unit}` },
                ]}
              />
            </div>
          )}
        </CardContent>
      </Card>
      <ConnectionCard tenantSlug={tenantSlug} outletId={outlet.id} role={role} supplier={supplier} />
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-slate-900">Latest orders at {outlet.name}</h2>
        <PurchaseOrderTable rows={orders} {...tables} />
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-slate-900">Latest goods received at {outlet.name}</h2>
        <ReceiptTable rows={receipts} {...tables} />
      </section>
    </div>
  );
}
