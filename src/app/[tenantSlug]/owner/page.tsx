import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { getSetup } from "@/db/queries/setup";
import { requirePermission } from "@/lib/tenant-context";
import { getTenantSummary, getDailyRevenue, getTopSellingDishes } from "@/db/queries/analytics";
import { DataTable } from "@/components/ui/data-table";
import { StatCard } from "@/components/ui/stat-card";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { RevenueChart } from "@/components/charts/revenue-chart";
import { formatCurrency, formatDay } from "@/lib/format";

export default async function OwnerDashboardPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const { tenant, outlets } = await requirePermission(tenantSlug, "administer");

  const setup = await getSetup(tenant);

  const [summary, daily, topDishes, today] = await Promise.all([
    getTenantSummary(tenant.id),
    getDailyRevenue(tenant.id, tenant.timezone, 14),
    getTopSellingDishes(tenant.id, { limit: 5 }),
    Promise.all(
      outlets.map(async (outlet) => ({
        outlet,
        ...(await getTenantSummary(tenant.id, { todayIn: tenant.timezone, outletId: outlet.id })),
      })),
    ),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Overview" description="All outlets together, since the beginning" />
      {!setup.finished && (
        <Link href={`/${tenantSlug}/owner/setup`} className={buttonVariants("primary", "md", "self-start")}>
          Continue the setup ({Object.values(setup.done).filter(Boolean).length} of {Object.keys(setup.done).length} done)
        </Link>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total orders" value={summary.totalOrders} />
        <StatCard label="Total revenue" value={formatCurrency(summary.totalRevenue, tenant.currency)} />
        <StatCard label="Not yet paid" value={formatCurrency(summary.unpaidTotal, tenant.currency)} />
        <StatCard label="Pending orders" value={summary.pendingOrders} />
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-slate-900">Today by outlet</h2>
        <DataTable
          rowKey={(row) => row.outlet.id}
          rows={today}
          columns={[
            { header: "Outlet", cell: (row) => row.outlet.name },
            { header: "Orders", cell: (row) => row.totalOrders },
            { header: "Received", cell: (row) => formatCurrency(row.totalRevenue, tenant.currency) },
            { header: "Not yet paid", cell: (row) => formatCurrency(row.unpaidTotal, tenant.currency) },
          ]}
        />
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Revenue — last 14 days</CardTitle>
        </CardHeader>
        <CardContent>
          {daily.length === 0 ? (
            <p className="text-sm text-slate-500">No paid orders in the last 14 days.</p>
          ) : (
            <RevenueChart
              data={daily.map((d) => ({
                label: formatDay(d.day),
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
