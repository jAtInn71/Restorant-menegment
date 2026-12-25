import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { PrintButton } from "@/components/ui/print-button";
import { getDailyReport } from "@/db/queries/reports";
import { businessDate } from "@/db/tx";
import { isDay } from "@/lib/day";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { fromPaise, toPaise } from "@/lib/money";
import { ALL_METHOD_LABELS } from "@/lib/order-label";
import { requirePermission } from "@/lib/tenant-context";
import { cn } from "@/lib/utils";

export default async function DayReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ date?: string }>;
}) {
  const { tenantSlug } = await params;
  const { date } = await searchParams;
  const { tenant, outlet } = await requirePermission(tenantSlug, "reports");
  const today = businessDate(tenant.timezone);
  const day = isDay(date) ? date : today;
  const report = await getDailyReport(outlet.id, tenant.timezone, day);
  const money = (paise: number) => formatCurrency(fromPaise(paise), tenant.currency);

  const sales: [string, string, boolean?][] = [
    ["Items sold", money(report.subtotal)],
    ["Discounts", money(-report.discount)],
    ["Tax on bills", money(report.tax)],
    ["Round off", money(report.roundOff)],
    [`Bills made (${report.billCount})`, money(report.billed), true],
    [`Bills voided (${report.voidedCount})`, money(-report.voidedTotal)],
    [`Refunds (${report.refundCount})`, money(-report.refunded)],
    ["Net sales", money(report.netSales), true],
    ["Tax after voids and refunds", money(report.netTax)],
    [`Orders cancelled (${report.cancelledCount})`, money(report.cancelledTotal)],
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Day report"
        description={`${outlet.name} · ${day}`}
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <form className="flex gap-2">
              <Input key={day} type="date" name="date" defaultValue={day} max={today} aria-label="Day" className="w-auto" />
              <Button type="submit" variant="outline">
                Show
              </Button>
            </form>
            <PrintButton />
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2 print:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Sales</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-1.5 text-sm">
            {sales.map(([label, value, strong]) => (
              <p
                key={label}
                className={cn("flex justify-between", strong ? "border-t border-slate-200 pt-1.5 font-semibold text-slate-900" : "text-slate-600")}
              >
                <span>{label}</span>
                <span>{value}</span>
              </p>
            ))}
            <p className="mt-2 text-xs text-slate-500">
              Voids and refunds count on the day they were made, even for an older bill.
            </p>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Money received: {money(report.received)}</CardTitle>
            </CardHeader>
            <CardContent>
              <DataTable
                rowKey={(m) => m.method}
                rows={report.methods}
                columns={[
                  { header: "By", cell: (m) => ALL_METHOD_LABELS[m.method] },
                  { header: "Received", cell: (m) => money(m.received) },
                  { header: "Refunded", cell: (m) => money(m.refunded) },
                  { header: "Net", cell: (m) => money(m.net) },
                ]}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>GST on bills, less voided bills</CardTitle>
            </CardHeader>
            <CardContent>
              {report.taxByRate.length === 0 ? (
                <p className="text-sm text-slate-500">No taxed sales.</p>
              ) : (
                <DataTable
                  rowKey={(t) => String(t.rate)}
                  rows={report.taxByRate}
                  columns={[
                    { header: "Rate", cell: (t) => `${Number((t.rate * 100).toFixed(2))}%` },
                    { header: "Taxable", cell: (t) => money(t.taxable) },
                    { header: "CGST", cell: (t) => money(t.cgst) },
                    { header: "SGST", cell: (t) => money(t.sgst) },
                  ]}
                />
              )}
              {report.refundedTax > 0 && (
                <p className="mt-2 text-xs text-slate-500">
                  Refunds also returned {money(report.refundedTax)} of tax, not taken off in this table.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-slate-900">Shifts closed this day</h2>
        {report.shifts.length === 0 ? (
          <p className="text-sm text-slate-500">None.</p>
        ) : (
          <DataTable
            rowKey={(s) => s.shift.id}
            rows={report.shifts}
            columns={[
              { header: "Closed", cell: (s) => formatDateTime(s.shift.closedAt!, tenant.timezone) },
              { header: "Opened by", cell: (s) => s.openedByName ?? "—" },
              { header: "Expected cash", cell: (s) => money(toPaise(s.shift.expectedCash!)) },
              { header: "Counted", cell: (s) => money(toPaise(s.shift.countedCash!)) },
              {
                header: "Difference",
                cell: (s) => money(toPaise(s.shift.countedCash!) - toPaise(s.shift.expectedCash!)),
              },
              { header: "Note", cell: (s) => s.shift.note ?? "" },
            ]}
          />
        )}
      </section>
    </div>
  );
}
