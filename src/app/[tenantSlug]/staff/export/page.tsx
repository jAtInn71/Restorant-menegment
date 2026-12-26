import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { EXPORT_FILES, type ExportFile } from "@/db/queries/accounting";
import { businessDate } from "@/db/tx";
import { addDays, addMonths, daysBetween, isDay } from "@/lib/day";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/tenant-context";

export default async function ExportPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const { tenantSlug } = await params;
  const query = await searchParams;
  const { tenant, outlet, role } = await requirePermission(tenantSlug, "reports");
  const today = businessDate(tenant.timezone);
  const thisMonth = `${today.slice(0, 8)}01`;
  const valid = isDay(query.from) && isDay(query.to) && query.from <= query.to && daysBetween(query.from, query.to) <= 366;
  // An accountant usually wants the month that is over.
  const [from, to] = valid ? [query.from!, query.to!] : [addMonths(thisMonth, -1), addDays(thisMonth, -1)];

  const files = (names: ExportFile[]) => (
    <ul className="flex flex-col divide-y divide-slate-100">
      {names.map((name) => (
        <li key={name} className="flex items-center justify-between gap-3 py-3 text-sm">
          <span className="font-medium text-slate-900">{EXPORT_FILES[name]}</span>
          <a
            href={`/${tenantSlug}/staff/export/${name}?from=${from}&to=${to}&outlet=${outlet.id}`}
            download
            aria-label={`Download ${EXPORT_FILES[name]}`}
            className={buttonVariants("outline", "sm")}
          >
            Download
          </a>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Files for the accountant"
        description={`${outlet.name} · ${from} to ${to}`}
        actions={
          <form className="flex flex-wrap gap-2">
            <Input key={`f${from}`} type="date" name="from" defaultValue={from} max={today} aria-label="From" className="w-auto" required />
            <Input key={`t${to}`} type="date" name="to" defaultValue={to} max={today} aria-label="To" className="w-auto" required />
            <Button type="submit" variant="outline">
              Choose dates
            </Button>
          </form>
        }
      />
      {!valid && (query.from || query.to) && <p className="text-sm text-red-600">Choose a period of at most one year. Last month is shown.</p>}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Tables for Excel</CardTitle>
          </CardHeader>
          <CardContent>
            {files(["bills.csv", "payments.csv", "credit-notes.csv", "purchases.csv", ...(can(role, "payroll") ? (["salaries.csv"] as const) : [])])}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Files for Tally</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {files(["tally-ledgers.xml", "tally-vouchers.xml"])}
            <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
              <li>In Tally, import the ledgers first (Import, Masters).</li>
              <li>Then import the vouchers (Import, Transactions).</li>
              <li>Try it in a copy of your company first, and let your accountant check it.</li>
            </ol>
            <p className="text-xs text-slate-500">
              Vouchers hold sales, GST, payments, refunds and purchases. Purchases are booked with their full amount, without a separate
              GST part. Salaries are only in the Excel table.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
