import { savePurchaseOrderAction } from "@/app/[tenantSlug]/staff/stock-actions";
import { PurchaseFields, type MaterialRow } from "@/components/stock-rows";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { db } from "@/db";
import { getMaterialUnits } from "@/db/queries/materials";
import { getSupplierPrices, getSuppliers, type PurchaseOrder } from "@/db/queries/purchases";

export async function PurchaseOrderForm({
  tenantSlug,
  tenant,
  outletId,
  order,
  lines,
}: {
  tenantSlug: string;
  tenant: { id: string; currency: string };
  outletId: string;
  order?: PurchaseOrder;
  lines?: MaterialRow[];
}) {
  const [suppliers, materials, prices] = await Promise.all([
    getSuppliers(tenant.id, { onlyActive: true }),
    getMaterialUnits(db, tenant.id),
    getSupplierPrices(tenant.id),
  ]);
  return (
    <Card className="max-w-3xl">
      <CardContent className="pt-5">
        <ActionForm
          action={savePurchaseOrderAction.bind(null, tenantSlug, outletId, order?.id ?? null)}
          submit={order ? "Save draft" : "Save as draft"}
        >
          <PurchaseFields
            suppliers={suppliers.map(({ id, name }) => ({ id, name }))}
            materials={materials}
            prices={prices}
            currency={tenant.currency}
            supplierId={order?.supplierId}
            supplierRequired
            initial={lines}
          />
          <p className="text-xs text-slate-500">Write prices with tax included, so dish costs are right.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Expected on (optional)" htmlFor="expectedOn">
              <Input id="expectedOn" name="expectedOn" type="date" defaultValue={order?.expectedOn ?? ""} />
            </FormField>
            <FormField label="Note for the supplier (optional)" htmlFor="note">
              <Input id="note" name="note" defaultValue={order?.note ?? ""} />
            </FormField>
          </div>
        </ActionForm>
      </CardContent>
    </Card>
  );
}
