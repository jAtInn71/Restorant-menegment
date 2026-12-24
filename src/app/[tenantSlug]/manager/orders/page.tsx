import Link from "next/link";
import { requireTenantRole } from "@/lib/tenant-context";
import { getOrdersForTenant } from "@/db/queries/orders";
import { PageHeader } from "@/components/ui/page-header";
import { DataTable } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { OrderStatusControls } from "@/app/[tenantSlug]/manager/orders/order-status-controls";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const STATUS_FILTERS = ["pending", "preparing", "ready", "completed", "cancelled"] as const;

export default async function ManagerOrdersPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ status?: string }>;
}) {
  const { tenantSlug } = await params;
  const { status } = await searchParams;
  const { tenant } = await requireTenantRole(tenantSlug, ["manager", "owner"]);

  const validStatus = STATUS_FILTERS.includes(status as (typeof STATUS_FILTERS)[number])
    ? (status as (typeof STATUS_FILTERS)[number])
    : undefined;
  const orders = await getOrdersForTenant(tenant.id, { status: validStatus });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Orders" />

      <div className="flex flex-wrap gap-2">
        <Link
          href={`/${tenantSlug}/manager/orders`}
          className={cn(
            "rounded-full px-3 py-1.5 text-sm font-medium",
            !validStatus ? "bg-accent text-accent-foreground" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
          )}
        >
          All
        </Link>
        {STATUS_FILTERS.map((s) => (
          <Link
            key={s}
            href={`/${tenantSlug}/manager/orders?status=${s}`}
            className={cn(
              "rounded-full px-3 py-1.5 text-sm font-medium capitalize",
              validStatus === s ? "bg-accent text-accent-foreground" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
            )}
          >
            {s}
          </Link>
        ))}
      </div>

      {orders.length === 0 ? (
        <EmptyState title="No orders" />
      ) : (
        <DataTable
          rowKey={(o) => o.id}
          rows={orders}
          columns={[
            { header: "Order", cell: (o) => `#${o.id.slice(0, 8).toUpperCase()}` },
            { header: "Customer", cell: (o) => o.guestName ?? "Registered customer" },
            {
              header: "Type",
              cell: (o) =>
                o.orderType === "dine_in" ? `Dine-in${o.tableNumber ? ` · Table ${o.tableNumber}` : ""}` : "Takeaway",
            },
            { header: "Placed", cell: (o) => formatDateTime(o.createdAt) },
            { header: "Total", cell: (o) => formatCurrency(o.total, tenant.currency) },
            { header: "Status", cell: (o) => <StatusBadge status={o.status} /> },
            {
              header: "",
              className: "text-right",
              cell: (o) => <OrderStatusControls tenantSlug={tenantSlug} orderId={o.id} status={o.status} />,
            },
          ]}
        />
      )}
    </div>
  );
}
