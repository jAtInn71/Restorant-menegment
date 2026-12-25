import { OrderTable } from "@/app/supplier/[organizationId]/order-table";
import { AutoRefresh } from "@/components/auto-refresh";
import { PageHeader } from "@/components/ui/page-header";
import { getSupplierOrders } from "@/db/queries/supplier-orders";
import { requireSupplierAccess } from "@/lib/supplier-context";

export default async function SupplierOrdersPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organization, base } = await requireSupplierAccess((await params).organizationId);
  return (
    <div className="flex flex-col gap-6">
      <AutoRefresh intervalMs={30_000} />
      <PageHeader title="Orders" description="The latest 100" />
      <OrderTable rows={await getSupplierOrders(organization.id)} base={base} />
    </div>
  );
}
