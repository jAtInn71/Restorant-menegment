import Link from "next/link";
import { RestaurantDashboard } from "@/components/restaurant-dashboard";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { StatCard } from "@/components/ui/stat-card";
import { getTenantSummary, getTopSellingDishes } from "@/db/queries/analytics";
import { getMenuItems } from "@/db/queries/menu";
import { getSetup } from "@/db/queries/setup";
import { formatCurrency } from "@/lib/format";
import { requirePermission } from "@/lib/tenant-context";

export default async function OwnerDashboardPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const ctx = await requirePermission(tenantSlug, "administer");
  const { tenant, outlets } = ctx;

  const [setup, summary, topDishes, menu, today] = await Promise.all([
    getSetup(tenant),
    getTenantSummary(tenant.id),
    getTopSellingDishes(tenant.id, { limit: 5 }),
    getMenuItems(tenant.id),
    Promise.all(
      outlets.map(async (outlet) => ({
        outlet,
        ...(await getTenantSummary(tenant.id, { todayIn: tenant.timezone, outletId: outlet.id })),
      })),
    ),
  ]);
  const photo = new Map(menu.map((item) => [item.id, item.imageUrl]));

  return (
    <>
      {!setup.finished && (
        <Link href={`/${tenantSlug}/owner/setup`} className={buttonVariants("primary", "md", "mb-5")}>
          Continue the setup ({Object.values(setup.done).filter(Boolean).length} of {Object.keys(setup.done).length} done)
        </Link>
      )}
      <RestaurantDashboard
        ctx={ctx}
        aside={
          <section className="flex flex-col gap-3">
            <h2 className="font-bold">Top dishes</h2>
            <Card className="p-4">
              {topDishes.length === 0 ? (
                <p className="text-sm text-slate-600">No sales yet.</p>
              ) : (
                <ol className="flex flex-col gap-3">
                  {topDishes.map((dish) => {
                    const src = dish.menuItemId && photo.get(dish.menuItemId);
                    return (
                      <li key={`${dish.menuItemId}${dish.name}`} className="flex items-center gap-3 text-sm">
                        {src ? (
                          // eslint-disable-next-line @next/next/no-img-element -- photos live in the restaurant's own storage
                          <img src={src} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded-[var(--radius-md)] object-cover" />
                        ) : (
                          <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-cream font-bold text-accent">
                            {dish.name.charAt(0)}
                          </span>
                        )}
                        <p className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{dish.name}</span>
                          <span className="text-slate-600">{dish.unitsSold} sold</span>
                        </p>
                        <span className="font-semibold">{formatCurrency(dish.revenue, tenant.currency)}</span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </Card>
          </section>
        }
      >
        {outlets.length > 1 && (
          <section className="flex flex-col gap-3">
            <h2 className="font-bold">Today by outlet</h2>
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
        )}
        <section className="flex flex-col gap-3">
          <h2 className="font-bold">Since the beginning{outlets.length > 1 && ", all outlets"}</h2>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <StatCard label="Orders" value={summary.totalOrders} />
            <StatCard label="Received" value={formatCurrency(summary.totalRevenue, tenant.currency)} />
            <StatCard label="Not yet paid" value={formatCurrency(summary.unpaidTotal, tenant.currency)} />
            <StatCard label="Orders in progress" value={summary.pendingOrders} />
          </div>
        </section>
      </RestaurantDashboard>
    </>
  );
}
