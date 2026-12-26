import { ArrowTrendingDownIcon, CubeIcon, ExclamationTriangleIcon, Squares2X2Icon } from "@heroicons/react/24/outline";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { BarChart } from "@/components/charts/bar-chart";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { getStock, getStockDays, type StockRow } from "@/db/queries/stock";
import { getSuppliers } from "@/db/queries/purchases";
import { formatCurrency, formatDay } from "@/lib/format";
import { can } from "@/lib/permissions";
import { formatQuantity } from "@/lib/stock";
import { requirePermission } from "@/lib/tenant-context";

const STATES: Record<StockRow["state"], { label: string; className: string }> = {
  ok: { label: "OK", className: "bg-emerald-100 text-emerald-800" },
  low: { label: "Low", className: "bg-amber-100 text-amber-800" },
  negative: { label: "Below zero", className: "bg-red-100 text-red-800" },
};

export default async function StockPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ show?: string }>;
}) {
  const { tenantSlug } = await params;
  const { show } = await searchParams;
  const { tenant, role, outlet } = await requirePermission(tenantSlug, "viewStock");
  const [all, days, suppliers] = await Promise.all([
    getStock(tenant.id, outlet.id),
    getStockDays(outlet.id, tenant.timezone, 7),
    getSuppliers(tenant.id, { onlyActive: true }),
  ]);
  const active = all.filter((m) => m.isActive);
  const alerts = active.filter((m) => m.state !== "ok");
  // Something switched off can still be on the shelf, so it stays visible until it is gone.
  const rows = show === "alerts" ? alerts : all.filter((m) => m.isActive || m.quantity !== 0 || show === "all");
  const money = (amount: number) => formatCurrency(amount, tenant.currency);
  const base = `/${tenantSlug}/staff/stock`;
  const negative = alerts.filter((m) => m.state === "negative");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Stock"
        description={outlet.name}
        actions={
          can(role, "manageStock") && (
            <Link href={`${base}/new`} className={buttonVariants("primary", "sm")}>
              Add material
            </Link>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard icon={CubeIcon} label="Stock value" value={money(all.reduce((sum, m) => sum + Math.max(m.value, 0), 0))} />
        <StatCard icon={ArrowTrendingDownIcon} tone="gold" label="Low" value={alerts.length - negative.length} />
        <StatCard icon={ExclamationTriangleIcon} tone={negative.length > 0 ? "red" : "orange"} label="Below zero" value={negative.length} />
        <StatCard icon={Squares2X2Icon} tone="purple" label="Materials in use" value={active.length} />
      </div>
      {negative.length > 0 && (
        <p className="rounded-[var(--radius-md)] bg-red-50 p-3 text-sm text-red-800">
          Below zero means more was used than the books say you had: {negative.map((m) => m.name).join(", ")}. Enter the missing
          purchase, or do a stock count.
        </p>
      )}
      <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
        <Card className="p-4 sm:p-5">
          <h2 className="mb-3 font-bold">Stock in and out, last 7 days</h2>
          {days.some((d) => d.in > 0 || d.out > 0) ? (
            <BarChart
              title="Value of stock in and out per day"
              labels={days.map((d) => formatDay(d.day))}
              series={[
                { name: "In", color: "#1f7a4d", values: days.map((d) => d.in) },
                { name: "Out", color: "#e8823a", values: days.map((d) => d.out) },
              ]}
              currency={tenant.currency}
              height={200}
            />
          ) : (
            <p className="text-sm text-slate-600">Nothing came in or went out in the last 7 days.</p>
          )}
        </Card>
        <Card className="p-4 sm:p-5">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-bold">Suppliers</h2>
            <Link href={`/${tenantSlug}/staff/suppliers`} className="text-sm font-semibold text-plum hover:underline">
              View all
            </Link>
          </div>
          {suppliers.length === 0 && <p className="text-sm text-slate-600">No suppliers yet.</p>}
          <ul className="divide-y divide-[#f3ebe1]">
            {suppliers.slice(0, 5).map((s) => (
              <li key={s.id}>
                <Link href={`/${tenantSlug}/staff/suppliers/${s.id}`} className="flex items-center gap-3 py-2.5 text-sm hover:underline">
                  <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cream font-bold text-accent">
                    {s.name.charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
                  <span className="shrink-0 text-slate-600">{s.phone}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <nav aria-label="Filter" className="flex flex-wrap gap-2">
        {(
          [
            ["", "In use"],
            ["alerts", `Low or below zero (${alerts.length})`],
            ["all", "Everything"],
          ] as const
        ).map(([value, label]) => (
          <Link
            key={value}
            href={value ? `${base}?show=${value}` : base}
            className={buttonVariants((show ?? "") === value ? "secondary" : "outline", "sm")}
          >
            {label}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState
          title={show === "alerts" ? "Nothing is low" : "No materials yet"}
          description={show === "alerts" ? undefined : "Add what you buy and store: rice, oil, vegetables, boxes."}
        />
      ) : (
        <DataTable
          rowKey={(m) => m.id}
          rows={rows}
          columns={[
            {
              header: "Material",
              cell: (m) => (
                <Link href={`${base}/${m.id}`} className="font-medium text-accent hover:underline">
                  {m.name}
                  {!m.isActive && <span className="font-normal text-slate-500"> (not in use)</span>}
                </Link>
              ),
            },
            { header: "Category", cell: (m) => m.category ?? "—" },
            { header: "In stock", cell: (m) => formatQuantity(m.quantity, m.unit) },
            { header: "Minimum", cell: (m) => (m.minStock > 0 ? formatQuantity(m.minStock, m.unit) : "—") },
            { header: "Order", cell: (m) => (m.state !== "ok" && m.reorderQuantity > 0 ? formatQuantity(m.reorderQuantity, m.unit) : "") },
            { header: "Average cost", cell: (m) => (m.unitCost > 0 ? `${money(m.unitCost)} / ${m.unit}` : "Not known") },
            { header: "Value", cell: (m) => money(m.value) },
            { header: "", cell: (m) => <Badge className={STATES[m.state].className}>{STATES[m.state].label}</Badge> },
          ]}
        />
      )}
    </div>
  );
}
