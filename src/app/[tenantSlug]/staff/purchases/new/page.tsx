import { PurchaseOrderForm } from "@/app/[tenantSlug]/staff/purchases/order-form";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/lib/tenant-context";

export default async function NewPurchaseOrderPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, outlet } = await requirePermission(tenantSlug, "manageStock");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="New purchase order" description={`${outlet.name} · it stays a draft until it is approved`} />
      <PurchaseOrderForm tenantSlug={tenantSlug} tenant={tenant} outletId={outlet.id} />
    </div>
  );
}
