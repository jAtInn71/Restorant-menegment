import { PurchaseOrderForm } from "@/app/[tenantSlug]/staff/purchases/order-form";
import { PageHeader } from "@/components/ui/page-header";
import { getPurchaseOrder } from "@/db/queries/purchases";
import { requirePermission } from "@/lib/tenant-context";
import { isUuid } from "@/lib/utils";

export default async function NewPurchaseOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ copy?: string }>;
}) {
  const { tenantSlug } = await params;
  const { copy } = await searchParams;
  const { tenant, outlet } = await requirePermission(tenantSlug, "manageStock");
  // A cancelled or rejected order can be written again, for example for another supplier.
  const old = copy && isUuid(copy) ? await getPurchaseOrder(outlet.id, copy) : null;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="New purchase order" description={`${outlet.name} · it stays a draft until it is approved`} />
      <PurchaseOrderForm
        tenantSlug={tenantSlug}
        tenant={tenant}
        outletId={outlet.id}
        lines={old?.lines.map(({ line }) => ({
          materialId: line.materialId,
          unit: line.unit,
          quantity: String(Number(line.requestedQuantity ?? line.quantity)),
          price: String(Number(line.requestedPrice ?? line.price)),
        }))}
      />
    </div>
  );
}
