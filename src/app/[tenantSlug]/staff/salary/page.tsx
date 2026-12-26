import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { getEmployees } from "@/db/queries/attendance";
import { getSalaries, monthEnd } from "@/db/queries/salaries";
import { businessDate } from "@/db/tx";
import { addMonths } from "@/lib/day";
import { formatCurrency } from "@/lib/format";
import { fromPaise, toPaise } from "@/lib/money";
import { PAY_LABELS } from "@/lib/payroll";
import { requirePermission } from "@/lib/tenant-context";
import { monthSchema } from "@/lib/validation";
import { monthName } from "@/app/[tenantSlug]/staff/salary/month-name";

export default async function SalaryPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  const { tenantSlug } = await params;
  const { month: asked } = await searchParams;
  const { tenant, outlet } = await requirePermission(tenantSlug, "payroll");
  const now = `${businessDate(tenant.timezone).slice(0, 8)}01`;
  const month = monthSchema.safeParse(asked).success && asked! <= now ? asked! : now;
  const rows = await getSalaries(await getEmployees(outlet.id, month, monthEnd(month)), month);
  const money = (paise: number) => formatCurrency(fromPaise(paise), tenant.currency);
  const base = `/${tenantSlug}/staff/salary`;
  const unpaid = rows.filter((r) => !r.payment);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Salary"
        description={`${outlet.name} · ${monthName(month)}`}
        actions={
          <>
            <Link href={`${base}?month=${addMonths(month, -1)}`} className={buttonVariants("outline", "md")}>
              Month before
            </Link>
            {month < now && (
              <Link href={`${base}?month=${addMonths(month, 1)}`} className={buttonVariants("outline", "md")}>
                Next month
              </Link>
            )}
            <Link href={`${base}/new`} className={buttonVariants("primary", "md")}>
              Add a person
            </Link>
          </>
        }
      />
      {rows.length === 0 ? (
        <EmptyState title="Nobody on the list for this month" description="Add the people you pay, also those without a login." />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Paid" value={money(rows.reduce((sum, r) => sum + toPaise(r.payment?.net ?? 0), 0))} />
            <StatCard label={month === now ? "Earned until now, not paid" : "Still to pay"} value={money(unpaid.reduce((sum, r) => sum + r.earned, 0))} />
            <StatCard label="Advances still open" value={money(rows.reduce((sum, r) => sum + r.advances, 0))} />
          </div>
          <DataTable
            rowKey={(r) => r.person.id}
            rows={rows}
            columns={[
              {
                header: "Name",
                cell: (r) => (
                  <Link href={`${base}/${r.person.id}?month=${month}`} className="font-medium text-accent hover:underline">
                    {r.person.name}
                  </Link>
                ),
              },
              { header: "Pay", cell: (r) => `${formatCurrency(r.person.payRate, tenant.currency)} ${PAY_LABELS[r.person.payType]}` },
              { header: "Worked", cell: (r) => r.details.present + r.details.half / 2 },
              { header: "Not marked", cell: (r) => (month < now && !r.payment && r.details.unmarked > 0 ? <strong className="text-amber-700">{r.details.unmarked}</strong> : r.details.unmarked) },
              { header: "Earned", cell: (r) => money(r.payment ? toPaise(r.payment.earned) : r.earned) },
              { header: "Advance open", cell: (r) => (r.advances > 0 ? money(r.advances) : "—") },
              {
                header: "",
                cell: (r) => (r.payment ? <Badge className="bg-emerald-100 text-emerald-800">Paid {formatCurrency(r.payment.net)}</Badge> : <Badge className="bg-slate-100 text-slate-600">Not paid</Badge>),
              },
            ]}
          />
        </>
      )}
    </div>
  );
}
