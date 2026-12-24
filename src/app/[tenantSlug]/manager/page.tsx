import Link from "next/link";
import { orderLabel } from "@/lib/order-label";
import { requirePermission } from "@/lib/tenant-context";
import { getTenantSummary } from "@/db/queries/analytics";
import { getOrdersForTenant } from "@/db/queries/orders";
import { countOpenPurchaseOrders } from "@/db/queries/purchases";
import { getStockAlerts } from "@/db/queries/stock";
import { getStockCounts } from "@/db/queries/stock-counts";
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
  const { tenant, outlet, account } = await requirePermission(tenantSlug, "adjust");

  const [summary, recent, stockAlerts, purchases, counts] = await Promise.all([
    getTenantSummary(tenant.id, { todayIn: tenant.timezone, outletId: outlet.id }),
    getOrdersForTenant(tenant.id, { outletId: outlet.id, limit: 8 }),
    getStockAlerts(tenant.id, outlet.id),
    countOpenPurchaseOrders(outlet.id),
    getStockCounts(outlet.id),
  ]);
  const waitingCount = counts.find((c) => c.count.status === "waiting");
  const todo = !account.modules.includes("materials") ? [] : [
    stockAlerts.length > 0 && {
      href: `/${tenantSlug}/staff/stock?show=alerts`,
      text: `Low stock: ${stockAlerts.slice(0, 5).map((m) => m.name).join(", ")}${stockAlerts.length > 5 ? ` and ${stockAlerts.length - 5} more` : ""}`,
    },
    purchases.drafts > 0 && {
      href: `/${tenantSlug}/staff/purchases`,
      text: `${purchases.drafts} purchase ${purchases.drafts === 1 ? "order waits" : "orders wait"} for approval`,
    },
    waitingCount && { href: `/${tenantSlug}/staff/counts/${waitingCount.count.id}`, text: "A stock count waits for approval" },
  ].filter((item) => item !== false && item !== undefined);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Today" description={outlet.name} />

      {todo.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-900">
          {todo.map((item) => (
            <li key={item.href}>
              <Link href={item.href} className="font-medium hover:underline">
                {item.text}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Orders today" value={summary.totalOrders} />
        <StatCard label="Revenue today" value={formatCurrency(summary.totalRevenue, tenant.currency)} />
        <StatCard label="Not yet paid today" value={formatCurrency(summary.unpaidTotal, tenant.currency)} />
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
              { header: "Order", cell: (o) => (
                  <Link href={`/${tenantSlug}/staff/orders/${o.id}`} className="font-medium text-accent">
                    {orderLabel(o)}
                  </Link>
                ),
              },
              { header: "Placed", cell: (o) => formatDateTime(o.createdAt, tenant.timezone) },
              { header: "Total", cell: (o) => formatCurrency(o.total, tenant.currency) },
              { header: "Status", cell: (o) => <StatusBadge status={o.status} /> },
            ]}
          />
        )}
      </div>
    </div>
  );
}
