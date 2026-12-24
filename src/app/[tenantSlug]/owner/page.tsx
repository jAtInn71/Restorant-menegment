import { requireTenantRole } from "@/lib/tenant-context";
import { getTenantSummary, getDailyRevenue, getTopSellingDishes } from "@/db/queries/analytics";
import { StatCard } from "@/components/ui/stat-card";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { RevenueChart } from "@/components/charts/revenue-chart";
import { formatCurrency, formatDate } from "@/lib/format";

export default async function OwnerDashboardPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const { tenant } = await requireTenantRole(tenantSlug, ["owner"]);

  const [summary, daily, topDishes] = await Promise.all([
    getTenantSummary(tenant.id),
    getDailyRevenue(tenant.id, 14),
    getTopSellingDishes(tenant.id, { limit: 5 }),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Dashboard" description="An overview of your restaurant's performance" />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Total orders" value={summary.totalOrders} />
        <StatCard label="Total revenue" value={formatCurrency(summary.totalRevenue, tenant.currency)} />
        <StatCard label="Pending orders" value={summary.pendingOrders} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Revenue — last 14 days</CardTitle>
        </CardHeader>
        <CardContent>
          {daily.length === 0 ? (
            <p className="text-sm text-slate-500">No orders yet.</p>
          ) : (
            <RevenueChart
              data={daily.map((d) => ({
                label: formatDate(d.day, { month: "short", day: "numeric" }),
                value: d.revenue,
              }))}
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Top dishes</CardTitle>
        </CardHeader>
        <CardContent>
          {topDishes.length === 0 ? (
            <p className="text-sm text-slate-500">No sales yet.</p>
          ) : (
            <div className="flex flex-col divide-y divide-slate-100">
              {topDishes.map((dish) => (
                <div key={dish.menuItemId ?? dish.name} className="flex items-center justify-between py-2 text-sm">
                  <span>{dish.name}</span>
                  <span className="text-slate-500">
                    {dish.unitsSold} sold · {formatCurrency(dish.revenue, tenant.currency)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
