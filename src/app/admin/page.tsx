import type { ReactNode } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { getPlatformNumbers } from "@/db/queries/restaurants";
import { getTickets } from "@/db/queries/support";
import { formatCurrency, formatDateTime, formatDay, formatLastDay } from "@/lib/format";
import { platformCan } from "@/lib/platform";
import { requirePlatform } from "@/lib/platform-context";

const percent = (part: number | null) => (part === null ? "No data yet" : `${Math.round(part * 100)}%`);

function List({ title, empty, items }: { title: string; empty: string; items: { key: string; href: string; name: string; note: ReactNode }[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {title} ({items.length})
        </CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        {items.length === 0 && <p className="text-slate-500">{empty}</p>}
        <ul className="flex flex-col gap-2">
          {items.slice(0, 8).map((item) => (
            <li key={item.key} className="flex flex-wrap justify-between gap-x-4">
              <Link href={item.href} className="font-medium text-accent">
                {item.name}
              </Link>
              <span className="text-slate-500">{item.note}</span>
            </li>
          ))}
        </ul>
        {items.length > 8 && <p className="mt-2 text-slate-500">and {items.length - 8} more</p>}
      </CardContent>
    </Card>
  );
}

export default async function AdminPage() {
  const { role } = await requirePlatform("view");
  const [n, tickets] = [await getPlatformNumbers(), platformCan(role, "support") ? await getTickets({ onlyOpen: true }) : []];
  const money = platformCan(role, "billing");
  const waiting = tickets.filter((t) => t.ticket.status === "waiting_us");
  const toCheck = n.rows.filter((r) => r.tenant.approval === "applied" && !r.tenant.closedAt);
  const href = (r: (typeof n.rows)[number]) => `/admin/restaurants/${r.tenant.id}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Dashboard" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Working restaurants" value={n.active} />
        <StatCard label="Paying restaurants" value={n.paying} />
        <StatCard label="New this month" value={n.newThisMonth} />
        <StatCard label="New demo requests" value={n.newLeads} />
        {money && (
          <>
            <StatCard label="Income this month, without GST" value={formatCurrency(n.incomeThisMonth)} />
            <StatCard label="Regular income per month" value={formatCurrency(n.monthlyIncome)} />
            <StatCard label="Unpaid renewals" value={formatCurrency(n.overdueTotal)} />
          </>
        )}
        <StatCard label="Bought after the trial" value={percent(n.trialToPaid)} />
        <StatCard label="Left in the last 30 days" value={percent(n.cancelRate)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <List
          title="To check"
          empty="No new restaurants to check."
          items={toCheck.map((r) => ({ key: r.tenant.id, href: href(r), name: r.tenant.name, note: `since ${formatDateTime(r.tenant.createdAt)}` }))}
        />
        <List
          title="Payment overdue"
          empty="Everyone has paid."
          items={n.overdue.map((r) => ({ key: r.tenant.id, href: href(r), name: r.tenant.name, note: `since ${formatDay(r.sub.paidUntil!)}` }))}
        />
        <List
          title="Trial ends within 7 days"
          empty="None."
          items={n.trialsEnding.map((r) => ({ key: r.tenant.id, href: href(r), name: r.tenant.name, note: `last day ${formatLastDay(r.sub.trialEndsOn)}` }))}
        />
        <List
          title="No order for a week"
          empty="Everyone is using it."
          items={n.atRisk.map((r) => ({
            key: r.tenant.id,
            href: href(r),
            name: r.tenant.name,
            note: r.lastOrderAt ? `last ${formatDateTime(r.lastOrderAt)}` : "never took an order",
          }))}
        />
        {platformCan(role, "support") && (
          <List
            title="Questions waiting for us"
            empty="No open questions."
            items={waiting.map(({ ticket, tenantName }) => ({
              key: ticket.id,
              href: `/admin/tickets/${ticket.id}`,
              name: `#${ticket.number} ${ticket.subject}`,
              note: `${ticket.priority === "urgent" ? "URGENT, " : ""}${tenantName}`,
            }))}
          />
        )}
      </div>
    </div>
  );
}
