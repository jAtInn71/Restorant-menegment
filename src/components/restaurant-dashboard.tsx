import {
  BookOpenIcon,
  CalendarDaysIcon,
  ChartBarIcon,
  ClockIcon,
  PlusIcon,
  ShoppingBagIcon,
  ShoppingCartIcon,
  UserGroupIcon,
} from "@heroicons/react/24/outline";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import dish from "@/db/demo-photos/paneer-tikka.jpg";
import { AutoRefresh } from "@/components/auto-refresh";
import { SalesCard } from "@/components/charts/sales-card";
import { FloorPlan, type FloorTable } from "@/components/floor-plan";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { StatCard } from "@/components/ui/stat-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { getServiceDays, getYesterdaySoFar } from "@/db/queries/analytics";
import { getOpenOrders, getOrderDishes, getOrdersForTenant } from "@/db/queries/orders";
import { countOpenPurchaseOrders } from "@/db/queries/purchases";
import { getExpected } from "@/db/queries/reservations";
import { getStockCounts } from "@/db/queries/stock-counts";
import { getStockAlerts } from "@/db/queries/stock";
import { getTables } from "@/db/queries/tables";
import { auth } from "@/lib/auth";
import { clockTime } from "@/lib/day";
import { formatCurrency, formatDay } from "@/lib/format";
import { orderLabel, shortId } from "@/lib/order-label";
import { can } from "@/lib/permissions";
import type { requirePermission } from "@/lib/tenant-context";

const DAYS = 90;

function greeting(time: string) {
  const hour = Number(time.slice(0, 2));
  if (hour >= 4 && hour < 12) return "Good morning";
  return hour >= 12 && hour < 17 ? "Good afternoon" : "Good evening";
}

/** Nothing yesterday means there is nothing to compare with. */
function change(now: number | null, before: number | null, moreIsGood = true) {
  if (now === null || !before) return undefined;
  const percent = Math.round(((now - before) / before) * 100);
  return { percent, good: percent === 0 || percent > 0 === moreIsGood, against: "than yesterday by now" };
}

const minutes = (n: number | null) => (n === null ? "—" : n < 60 ? `${Math.round(n)} min` : `${Math.floor(n / 60)}h ${Math.round(n % 60)}m`);

/** What an owner or manager sees first: the chosen outlet, right now. */
export async function RestaurantDashboard({
  ctx: { tenant, outlet, role, account },
  children,
  aside,
}: {
  ctx: Awaited<ReturnType<typeof requirePermission>>;
  /** Below everything else. */
  children?: ReactNode;
  /** Next to the recent orders. */
  aside?: ReactNode;
}) {
  const materials = account.modules.includes("materials");
  const [session, days, yesterday, recent, tables, open, expected, stockAlerts, purchases, counts] = await Promise.all([
    auth(),
    getServiceDays(tenant.id, tenant.timezone, DAYS, outlet.id),
    getYesterdaySoFar(tenant.id, tenant.timezone, outlet.id),
    getOrdersForTenant(tenant.id, { outletId: outlet.id, limit: 6 }),
    getTables(tenant.id, outlet.id),
    getOpenOrders(outlet.id),
    getExpected(outlet.id, tenant.timezone),
    materials ? getStockAlerts(tenant.id, outlet.id) : [],
    countOpenPurchaseOrders(outlet.id),
    getStockCounts(outlet.id),
  ]);
  const dishes = await getOrderDishes(recent.map((o) => o.id));
  const today = days[days.length - 1];
  const week = (key: "received" | "orders" | "guests") => days.slice(-7).map((d) => d[key]);
  const base = `/${tenant.slug}`;
  const firstName = session?.user?.name?.trim().split(/\s+/)[0];

  const waitingCount = counts.find((c) => c.count.status === "waiting");
  const todo = !materials ? [] : [
    stockAlerts.length > 0 && {
      href: `${base}/staff/stock?show=alerts`,
      text: `Low stock: ${stockAlerts.slice(0, 5).map((m) => m.name).join(", ")}${stockAlerts.length > 5 ? ` and ${stockAlerts.length - 5} more` : ""}`,
    },
    purchases.drafts > 0 && {
      href: `${base}/staff/purchases`,
      text: `${purchases.drafts} purchase ${purchases.drafts === 1 ? "order waits" : "orders wait"} for approval`,
    },
    waitingCount && { href: `${base}/staff/counts/${waitingCount.count.id}`, text: "A stock count waits for approval" },
  ].filter((item) => item !== false && item !== undefined);

  const floor = tables.map((table): FloorTable => {
    const order = open.find((o) => o.order.tableId === table.id)?.order;
    const booked = expected.some((b) => b.tableId === table.id);
    return {
      id: table.id,
      name: table.name,
      seats: table.capacity,
      status: order ? "occupied" : booked && table.status === "available" ? "reserved" : table.status,
      href: order ? `${base}/staff/orders/${order.id}` : `${base}/staff/new?table=${table.id}`,
    };
  });
  const quick = [
    { label: "New order", href: `${base}/staff/new`, icon: PlusIcon, look: "bg-plum/10 text-plum" },
    { label: "Reserve table", href: `${base}/staff/bookings`, icon: CalendarDaysIcon, look: "bg-tangerine/15 text-[#a84a08]" },
    can(role, "menu") && { label: "Add dish", href: `${base}/owner/menu/new`, icon: BookOpenIcon, look: "bg-leaf/10 text-leaf" },
    { label: "Day report", href: `${base}/staff/report`, icon: ChartBarIcon, look: "bg-marigold/25 text-[#7a5600]" },
  ].filter((q) => q !== false);

  return (
    <div className="flex flex-col gap-5">
      <AutoRefresh intervalMs={30000} />
      <section className="relative isolate overflow-hidden rounded-[var(--radius-lg)] bg-[#17110d] text-white">
        <Image src={dish} alt="" preload sizes="60vw" className="absolute inset-y-0 right-0 -z-10 h-full w-3/5 object-cover object-[50%_42%] [mask-image:linear-gradient(to_right,transparent,black_45%)]" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#17110d] via-[#17110d]/60 to-[#17110d]/30" />
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-6 sm:px-7 sm:py-8">
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {greeting(clockTime(new Date(), tenant.timezone))}
              {firstName && `, ${firstName}`}
            </h1>
            <p className="mt-1 text-sm text-white/85">What is happening at {outlet.name} today.</p>
          </div>
          <div className="text-sm sm:text-right">
            <p className="inline-flex items-center gap-2 rounded-full border border-white/40 bg-black/50 px-4 py-1.5 font-semibold">
              <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${outlet.acceptingOrders ? "bg-[#4ade80]" : "bg-[#fb7185]"}`} />
              {outlet.acceptingOrders ? "Online orders on" : "Online orders off"}
            </p>
            {outlet.takesBookings && (
              <p className="mt-1.5 [text-shadow:0_1px_3px_black]">
                Bookings {outlet.bookingFrom} – {outlet.bookingTo}
              </p>
            )}
          </div>
        </div>
      </section>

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

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Sales today" value={formatCurrency(today.received, tenant.currency)} icon={ShoppingBagIcon} days={week("received")} trend={change(today.received, yesterday.received)} />
        <StatCard label="Orders today" value={today.orders} icon={ShoppingCartIcon} days={week("orders")} trend={change(today.orders, yesterday.orders)} />
        <StatCard label="Dine-in guests today" value={today.guests} icon={UserGroupIcon} days={week("guests")} trend={change(today.guests, yesterday.guests)} />
        <StatCard
          label="From order to ready"
          tone="green"
          value={minutes(today.minutesToReady)}
          icon={ClockIcon}
          days={days.slice(-7).flatMap((d) => d.minutesToReady ?? [])}
          trend={change(today.minutesToReady, yesterday.minutesToReady, false)}
        />
      </div>

      <div className="grid gap-4 sm:gap-5 lg:grid-cols-2 2xl:grid-cols-[1.25fr_1fr_11rem]">
        <Card className="flex min-h-80 flex-col gap-3 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-bold">Live floor plan</h2>
            <Link href={`${base}/staff`} className="text-sm font-semibold text-plum hover:underline">
              Tables &amp; orders
            </Link>
          </div>
          {floor.length > 0 ? (
            <FloorPlan tables={floor} />
          ) : (
            <p className="text-sm text-slate-600">
              No tables yet.{" "}
              <Link href={`${base}/owner/tables/new`} className="font-semibold text-accent underline">
                Add a table
              </Link>
            </p>
          )}
        </Card>
        <SalesCard data={days.map((d) => ({ label: formatDay(d.day), value: d.received }))} currency={tenant.currency} />
        <nav aria-label="Quick actions" className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:col-span-2 2xl:col-span-1 2xl:grid-cols-1">
          {quick.map((q) => (
            <Link
              key={q.label}
              href={q.href}
              className="card-shadow flex flex-col items-center justify-center gap-2 rounded-[var(--radius-lg)] border border-[#efe6dc] bg-white p-3 text-center text-sm font-semibold transition hover:-translate-y-0.5 hover:border-plum/40"
            >
              <span className={`flex h-10 w-10 items-center justify-center rounded-full ${q.look}`}>
                <q.icon aria-hidden="true" className="h-5 w-5" />
              </span>
              {q.label}
            </Link>
          ))}
        </nav>
      </div>

      <div className={aside ? "grid items-start gap-5 xl:grid-cols-[1fr_20rem]" : ""}>
        <section className="flex min-w-0 flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold">Recent orders</h2>
            <Link href={`${base}/manager/orders`} className="text-sm font-semibold text-plum hover:underline">
              View all
            </Link>
          </div>
          {recent.length === 0 ? (
            <Card className="p-5 text-sm text-slate-600">No orders yet. The first one will show here.</Card>
          ) : (
            <DataTable
              rowKey={(o) => o.id}
              rows={recent}
              columns={[
                {
                  header: "Order",
                  cell: (o) => (
                    <Link href={`${base}/staff/orders/${o.id}`} className="font-semibold text-slate-900 hover:underline">
                      {shortId(o.id)}
                    </Link>
                  ),
                },
                { header: "Where", cell: (o) => <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium whitespace-nowrap">{orderLabel(o)}</span> },
                { header: "Dishes", cell: (o) => <span className="line-clamp-1 min-w-40">{dishes.get(o.id) ?? "—"}</span> },
                { header: "Amount", cell: (o) => <span className="font-semibold text-slate-900">{formatCurrency(o.total, tenant.currency)}</span> },
                { header: "Status", cell: (o) => <StatusBadge status={o.status} /> },
                { header: "Time", className: "whitespace-nowrap", cell: (o) => <OrderTime at={o.createdAt} timeZone={tenant.timezone} today={today.day} /> },
              ]}
            />
          )}
        </section>
        {aside}
      </div>
      {children}
    </div>
  );
}

function OrderTime({ at, timeZone, today }: { at: Date; timeZone: string; today: string }) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone }).format(at);
  return (
    <>
      {day !== today && `${formatDay(day)}, `}
      {clockTime(at, timeZone)}
    </>
  );
}
