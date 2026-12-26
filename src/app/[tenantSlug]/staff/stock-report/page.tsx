import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { PrintButton } from "@/components/ui/print-button";
import { StatCard } from "@/components/ui/stat-card";
import { getPurchaseReport } from "@/db/queries/purchases";
import { getStockReport, stockPeriod, type StockReportRow } from "@/db/queries/stock";
import { businessDate } from "@/db/tx";
import { isDay } from "@/lib/day";
import { formatCurrency } from "@/lib/format";
import { formatQuantity } from "@/lib/stock";
import { requirePermission } from "@/lib/tenant-context";
import { cn } from "@/lib/utils";

export default async function StockReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const { tenantSlug } = await params;
  const query = await searchParams;
  const { tenant, outlet } = await requirePermission(tenantSlug, "viewStock");
  const today = businessDate(tenant.timezone);
  const to = isDay(query.to) ? query.to : today;
  const monthStart = `${to.slice(0, 8)}01`;
  const from = isDay(query.from) && query.from <= to ? query.from : monthStart;
  const period = stockPeriod(tenant.timezone, from, to);
  const [rows, purchases] = await Promise.all([getStockReport(outlet.id, period), getPurchaseReport(outlet.id, period)]);
  const money = (amount: number | string) => formatCurrency(amount, tenant.currency);
  const sum = (pick: (row: StockReportRow) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const unexplained = sum((r) => r.unexplained.value);
  const uncounted = rows.filter((r) => !r.counted).length;
  const quantity = (pick: (row: StockReportRow) => number) => {
    const cell = (r: StockReportRow) => (pick(r) === 0 ? "—" : formatQuantity(pick(r), r.unit));
    return cell;
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Stock report"
        description={`${outlet.name} · ${from === to ? from : `${from} to ${to}`}`}
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <form className="flex flex-wrap gap-2">
              <Input key={`f${from}`} type="date" name="from" defaultValue={from} max={today} aria-label="From" className="w-auto" />
              <Input key={`t${to}`} type="date" name="to" defaultValue={to} max={today} aria-label="To" className="w-auto" />
              <Button type="submit" variant="outline">
                Show
              </Button>
            </form>
            <PrintButton />
          </div>
        }
      />
      {rows.length === 0 ? (
        <EmptyState title="No stock yet" description="Buy something or enter opening stock first." />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <StatCard label="Bought" value={money(sum((r) => r.bought.value))} />
            <StatCard label="Used in sold dishes" value={money(sum((r) => r.expected.value))} />
            <StatCard label="Waste" value={money(sum((r) => r.waste.value))} />
            <StatCard label={unexplained < 0 ? "Found extra" : "Missing"} value={money(Math.abs(unexplained))} />
            <StatCard label="Stock value at the end" value={money(sum((r) => r.end.value))} />
          </div>

          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-slate-900">Expected use against actual use</h2>
            <p className="text-sm text-slate-500">
              Expected comes from the recipes of the dishes sold. Actual is what really left the shelf. Missing is what neither sales
              nor waste explain: too large servings, a wrong recipe, or theft.
            </p>
            {uncounted > 0 && (
              <p className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-800">
                {uncounted} {uncounted === 1 ? "material was" : "materials were"} not counted in this period, so nothing missing can show
                for {uncounted === 1 ? "it" : "them"} yet.
              </p>
            )}
            <DataTable
              rowKey={(r) => r.id}
              rows={[...rows].sort((a, b) => b.unexplained.value - a.unexplained.value || a.name.localeCompare(b.name))}
              columns={[
                {
                  header: "Material",
                  cell: (r) => (
                    <Link href={`/${tenantSlug}/staff/stock/${r.id}`} className="font-medium text-accent hover:underline">
                      {r.name}
                    </Link>
                  ),
                },
                { header: "Start", cell: quantity((r) => r.start.quantity) },
                { header: "Bought", cell: quantity((r) => r.bought.quantity) },
                { header: "Transfers, batches", cell: quantity((r) => r.moved.quantity) },
                { header: "Expected use", cell: quantity((r) => r.expected.quantity) },
                { header: "Waste", cell: quantity((r) => r.waste.quantity) },
                { header: "Actual use", cell: quantity((r) => r.actual.quantity) },
                {
                  header: "Missing",
                  cell: (r) =>
                    !r.counted ? (
                      <span className="text-slate-400">Not counted</span>
                    ) : (
                      <span className={cn(r.unexplained.quantity > 0 && "font-semibold text-red-700")}>
                        {r.unexplained.quantity === 0
                          ? "None"
                          : `${formatQuantity(r.unexplained.quantity, r.unit)} (${money(r.unexplained.value)})`}
                      </span>
                    ),
                },
                { header: "End", cell: (r) => formatQuantity(r.end.quantity, r.unit) },
                { header: "End value", cell: (r) => money(r.end.value) },
              ]}
            />
          </section>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2 print:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Purchases by supplier</CardTitle>
              </CardHeader>
              <CardContent>
                <DataTable
                  rowKey={(s) => s.id ?? "none"}
                  rows={purchases.bySupplier}
                  columns={[
                    { header: "Supplier", cell: (s) => s.name ?? "Market or shop" },
                    { header: "Times", cell: (s) => s.receipts },
                    { header: "Amount", cell: (s) => money(s.amount) },
                  ]}
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Purchases by material</CardTitle>
              </CardHeader>
              <CardContent>
                <DataTable
                  rowKey={(m) => m.id}
                  rows={purchases.byMaterial}
                  columns={[
                    { header: "Material", cell: (m) => m.name },
                    { header: "Quantity", cell: (m) => formatQuantity(m.quantity, m.unit) },
                    { header: "Amount", cell: (m) => money(m.amount) },
                    {
                      header: "Average",
                      cell: (m) => (Number(m.quantity) > 0 ? `${money(Number(m.amount) / Number(m.quantity))} / ${m.unit}` : "—"),
                    },
                  ]}
                />
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
