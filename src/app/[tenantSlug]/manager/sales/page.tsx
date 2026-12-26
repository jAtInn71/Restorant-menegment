import { requirePermission } from "@/lib/tenant-context";
import { getDailyRevenue } from "@/db/queries/analytics";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { RevenueChart } from "@/components/charts/revenue-chart";
import { formatCurrency, formatDay } from "@/lib/format";

const RANGE_OPTIONS = [
  { label: "Last 7 days", value: "7" },
  { label: "Last 30 days", value: "30" },
  { label: "Last 90 days", value: "90" },
];

export default async function SalesPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ days?: string }>;
}) {
  const { tenantSlug } = await params;
  const { days: daysParam } = await searchParams;
  const { tenant, outlet } = await requirePermission(tenantSlug, "adjust");

  const days = RANGE_OPTIONS.some((opt) => opt.value === daysParam) ? Number(daysParam) : 7;
  const daily = await getDailyRevenue(tenant.id, tenant.timezone, days, outlet.id);

  const totalRevenue = daily.reduce((sum, d) => sum + d.revenue, 0);
  const totalOrders = daily.reduce((sum, d) => sum + d.orderCount, 0);
  const avgOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Sales" description={`${outlet.name} · money received, less refunds`} />

      <form className="flex items-end gap-3">
        <div>
          <label htmlFor="days" className="mb-1.5 block text-sm font-medium text-slate-700">
            Date range
          </label>
          <select
            id="days"
            name="days"
            defaultValue={String(days)}
            className="h-10 rounded-[var(--radius-md)] border border-slate-300 bg-white px-3 text-sm"
          >
            {RANGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          className="h-10 rounded-[var(--radius-md)] border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Apply
        </button>
      </form>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Revenue in range" value={formatCurrency(totalRevenue, tenant.currency)} />
        <StatCard label="Paid orders in range" value={totalOrders} />
        <StatCard label="Avg order value" value={formatCurrency(avgOrderValue, tenant.currency)} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Daily revenue</CardTitle>
        </CardHeader>
        <CardContent>
          {daily.length === 0 ? (
            <p className="text-sm text-slate-500">No paid orders in this range.</p>
          ) : (
            <RevenueChart
              currency={tenant.currency}
              data={daily.map((d) => ({
                label: formatDay(d.day),
                value: d.revenue,
              }))}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
