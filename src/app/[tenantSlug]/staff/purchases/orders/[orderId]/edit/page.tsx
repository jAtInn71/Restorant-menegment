import { notFound, redirect } from "next/navigation";
import { PurchaseOrderForm } from "@/app/[tenantSlug]/staff/purchases/order-form";
import { PageHeader } from "@/components/ui/page-header";
import { getPurchaseOrder } from "@/db/queries/purchases";
import { requirePermission } from "@/lib/tenant-context";
import { isUuid } from "@/lib/utils";

export default async function EditPurchaseOrderPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; orderId: string }>;
}) {
  const { tenantSlug, orderId } = await params;
  const { tenant, outlet } = await requirePermission(tenantSlug, "manageStock");
  const found = isUuid(orderId) ? await getPurchaseOrder(outlet.id, orderId) : null;
  if (!found) notFound();
  if (found.order.status !== "draft") redirect(`/${tenantSlug}/staff/purchases/orders/${orderId}`);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={`Change ${found.order.number}`} description={outlet.name} />
      <PurchaseOrderForm
        tenantSlug={tenantSlug}
        tenant={tenant}
        outletId={outlet.id}
        order={found.order}
        lines={found.lines.map(({ line }) => ({
          materialId: line.materialId,
          unit: line.unit,
          quantity: String(Number(line.quantity)),
          price: String(Number(line.price)),
        }))}
      />
    </div>
  );
}
