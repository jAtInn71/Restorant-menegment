import Link from "next/link";
import { requireTenantRole } from "@/lib/tenant-context";
import { getTenantSummary } from "@/db/queries/analytics";
import { getOrdersForTenant } from "@/db/queries/orders";
import { StatCard } from "@/components/ui/stat-card";
import { PageHeader } from "@/components/ui/page-header";
import { DataTable } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { formatCurrency, formatDateTime } from "@/lib/format";

export default async function ManagerDashboardPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const { tenant } = await requireTenantRole(tenantSlug, ["manager", "owner"]);

  const [summary, orders] = await Promise.all([getTenantSummary(tenant.id), getOrdersForTenant(tenant.id)]);
  const recent = orders.slice(0, 8);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Dashboard" description="Today's operations at a glance" />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Total orders" value={summary.totalOrders} />
        <StatCard label="Total revenue" value={formatCurrency(summary.totalRevenue, tenant.currency)} />
        <StatCard label="Pending orders" value={summary.pendingOrders} />
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Recent orders</h2>
          <Link href={`/${tenantSlug}/manager/orders`} className="text-sm font-medium text-accent">
            View all
          </Link>
        </div>
        {recent.length === 0 ? (
          <EmptyState title="No orders yet" />
        ) : (
          <DataTable
            rowKey={(o) => o.id}
            rows={recent}
            columns={[
              { header: "Order", cell: (o) => `#${o.id.slice(0, 8).toUpperCase()}` },
              { header: "Placed", cell: (o) => formatDateTime(o.createdAt) },
              { header: "Total", cell: (o) => formatCurrency(o.total, tenant.currency) },
              { header: "Status", cell: (o) => <StatusBadge status={o.status} /> },
            ]}
          />
        )}
      </div>
    </div>
  );
}
