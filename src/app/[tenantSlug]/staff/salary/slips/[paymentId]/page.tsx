import { notFound } from "next/navigation";
import { monthName } from "@/app/[tenantSlug]/staff/salary/month-name";
import { Card, CardContent } from "@/components/ui/card";
import { PrintButton } from "@/components/ui/print-button";
import { getSalarySlip } from "@/db/queries/salaries";
import { formatCurrency, formatDate } from "@/lib/format";
import { ATTENDANCE_LABELS, ATTENDANCE_STATUSES, formatHours, PAY_LABELS } from "@/lib/payroll";
import { requirePermission } from "@/lib/tenant-context";
import { cn } from "@/lib/utils";

const METHODS = { cash: "cash", upi: "UPI", bank: "bank" };

export default async function SalarySlipPage({ params }: { params: Promise<{ tenantSlug: string; paymentId: string }> }) {
  const { tenantSlug, paymentId } = await params;
  const { tenant, actor } = await requirePermission(tenantSlug, "payroll");
  const slip = await getSalarySlip(actor, paymentId);
  if (!slip) notFound();
  const { payment: p, outlet } = slip;
  const d = p.details;
  const money = (amount: string) => formatCurrency(amount, tenant.currency);
  const lines: [string, string, boolean?][] = [
    ["Earned", money(p.earned)],
    ...(Number(p.extra) > 0 ? [["Extra", money(p.extra)] as [string, string]] : []),
    ...(Number(p.deduction) > 0 ? [["Deduction", `−${money(p.deduction)}`] as [string, string]] : []),
    ...(Number(p.advance) > 0 ? [["Advance taken back", `−${money(p.advance)}`] as [string, string]] : []),
    ["Paid", money(p.net), true],
  ];
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <div className="print:hidden">
        <PrintButton />
      </div>
      <Card>
        <CardContent className="flex flex-col gap-5 p-6 text-sm">
          <div>
            <h1 className="text-lg font-semibold text-slate-900">{tenant.legalName || tenant.name}</h1>
            <p className="text-slate-500">{[outlet.name, outlet.address].filter(Boolean).join(", ")}</p>
          </div>
          {p.cancelledAt && <p className="font-semibold text-red-700">CANCELLED: {p.cancelReason}</p>}
          <div>
            <p className="font-semibold text-slate-900">Salary slip for {monthName(p.month)}</p>
            <p>{[d.name, d.job].filter(Boolean).join(", ")}</p>
            <p className="text-slate-500">
              {money(d.payRate)} {PAY_LABELS[d.payType]}
            </p>
          </div>
          <ul className="grid grid-cols-2 gap-x-8 gap-y-1 text-slate-600">
            {ATTENDANCE_STATUSES.map((s) => (
              <li key={s} className="flex justify-between">
                <span>{ATTENDANCE_LABELS[s]}</span>
                <span>{d[s]}</span>
              </li>
            ))}
            {d.minutes > 0 && (
              <li className="flex justify-between">
                <span>Hours</span>
                <span>{formatHours(d.minutes)}</span>
              </li>
            )}
          </ul>
          <div className="flex flex-col gap-1 border-t border-slate-200 pt-3">
            {lines.map(([label, value, strong]) => (
              <p key={label} className={cn("flex justify-between", strong && "text-base font-semibold text-slate-900")}>
                <span>{label}</span>
                <span>{value}</span>
              </p>
            ))}
          </div>
          <p className="text-slate-500">
            Paid by {METHODS[p.method]} on {formatDate(`${p.paidOn}T12:00:00Z`)}
            {p.note && `. ${p.note}`}
          </p>
          <div className="mt-10 flex justify-between text-slate-500">
            <span>Signature, employer</span>
            <span>Signature, employee</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
