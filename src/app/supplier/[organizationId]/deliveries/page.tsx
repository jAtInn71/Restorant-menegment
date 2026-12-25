import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getSupplierDeliveries } from "@/db/queries/supplier-deliveries";
import { formatDateTime } from "@/lib/format";
import { DELIVERY_STATUS } from "@/lib/supplier";
import { requireSupplierAccess } from "@/lib/supplier-context";

export default async function SupplierDeliveriesPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organization, base } = await requireSupplierAccess((await params).organizationId);
  const rows = await getSupplierDeliveries(organization.id);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Deliveries" description="Make a delivery on the page of its order" />
      {rows.length === 0 ? (
        <EmptyState title="No deliveries yet" />
      ) : (
        <DataTable
          rowKey={(r) => r.delivery.id}
          rows={rows}
          columns={[
            {
              header: "Delivery note",
              cell: (r) => (
                <Link href={`${base}/deliveries/${r.delivery.id}`} className="font-medium whitespace-nowrap text-accent hover:underline">
                  {r.delivery.number}
                </Link>
              ),
            },
            {
              header: "Order",
              cell: (r) => (
                <Link href={`${base}/orders/${r.order.id}`} className="text-accent hover:underline">
                  {r.order.number}
                </Link>
              ),
            },
            { header: "Restaurant", cell: (r) => `${r.restaurant}, ${r.outlet}` },
            { header: "Left", cell: (r) => (r.delivery.sentAt ? formatDateTime(r.delivery.sentAt) : "—") },
            { header: "Driver", cell: (r) => r.delivery.driverName ?? "—" },
            {
              header: "Status",
              cell: ({ delivery }) => (
                <Badge className={DELIVERY_STATUS[delivery.status].className}>{DELIVERY_STATUS[delivery.status].label}</Badge>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
