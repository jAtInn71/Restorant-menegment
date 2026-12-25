import { receiveGoodsAction } from "@/app/[tenantSlug]/staff/stock-actions";
import { PurchaseFields } from "@/components/stock-rows";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { db } from "@/db";
import { getMaterialUnits } from "@/db/queries/materials";
import { getSupplierPrices, getSuppliers } from "@/db/queries/purchases";
import { requirePermission } from "@/lib/tenant-context";

export default async function DirectPurchasePage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, outlet } = await requirePermission(tenantSlug, "manageStock");
  const [suppliers, materials, prices] = await Promise.all([
    getSuppliers(tenant.id, { onlyActive: true }),
    getMaterialUnits(db, tenant.id),
    getSupplierPrices(tenant.id),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Bought directly" description={`${outlet.name} · for goods you already have, without an order`} />
      <Card className="max-w-4xl">
        <CardContent className="pt-5">
          <ActionForm action={receiveGoodsAction.bind(null, tenantSlug, outlet.id, null, null)} submit="Add to stock">
            <PurchaseFields
              suppliers={suppliers.map(({ id, name }) => ({ id, name }))}
              materials={materials}
              prices={prices}
              currency={tenant.currency}
              receiving
            />
            <p className="text-xs text-slate-500">Write prices with tax included. Batch and expiry can stay empty.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Supplier's bill number (optional)" htmlFor="supplierBillNumber">
                <Input id="supplierBillNumber" name="supplierBillNumber" />
              </FormField>
              <FormField label="Note (optional)" htmlFor="note">
                <Input id="note" name="note" />
              </FormField>
            </div>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
