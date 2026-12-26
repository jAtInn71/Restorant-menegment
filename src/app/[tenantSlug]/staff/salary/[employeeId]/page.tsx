import Link from "next/link";
import { notFound } from "next/navigation";
import { EmployeeFields } from "@/app/[tenantSlug]/staff/salary/employee-fields";
import { monthName } from "@/app/[tenantSlug]/staff/salary/month-name";
import {
  advanceAction,
  cancelAdvanceAction,
  cancelSalaryAction,
  paySalaryAction,
  saveEmployeeAction,
} from "@/app/[tenantSlug]/staff/people-actions";
import { ActionForm } from "@/components/ui/action-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { DetailsPanel } from "@/components/ui/details-panel";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { getEmployee, getFreeLogins } from "@/db/queries/attendance";
import { getSalaries, getSalaryHistory, monthEnd } from "@/db/queries/salaries";
import { businessDate } from "@/db/tx";
import { formatCurrency, formatDay } from "@/lib/format";
import { fromPaise } from "@/lib/money";
import { ATTENDANCE_LABELS, ATTENDANCE_STATUSES, formatHours, PAY_LABELS } from "@/lib/payroll";
import { requirePermission } from "@/lib/tenant-context";
import { isUuid } from "@/lib/utils";
import { monthSchema } from "@/lib/validation";

export default async function EmployeePage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string; employeeId: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  const { tenantSlug, employeeId } = await params;
  const { month: asked } = await searchParams;
  const { tenant, outlet, actor } = await requirePermission(tenantSlug, "payroll");
  const person = isUuid(employeeId) ? await getEmployee(actor, employeeId) : null;
  if (!person) notFound();
  const today = businessDate(tenant.timezone);
  const now = `${today.slice(0, 8)}01`;
  const month = monthSchema.safeParse(asked).success && asked! <= now ? asked! : now;
  const [[salary], history, logins] = await Promise.all([
    getSalaries([person], month),
    getSalaryHistory(person.id),
    getFreeLogins(tenant.id, person.userId),
  ]);
  const { details, earned, advances, payment } = salary;
  const money = (paise: number) => formatCurrency(fromPaise(paise), tenant.currency);
  const target = [tenantSlug, outlet.id, person.id] as const;
  const payable = today > monthEnd(month) || (person.leftOn !== null && person.leftOn < today);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={person.name}
        description={[person.job, `${formatCurrency(person.payRate, tenant.currency)} ${PAY_LABELS[person.payType]}`, outlet.name].filter(Boolean).join(" · ")}
        actions={
          <Link href={`/${tenantSlug}/staff/salary?month=${month}`} className={buttonVariants("outline", "sm")}>
            Everybody
          </Link>
        }
      />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{monthName(month)}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm">
            <ul className="grid grid-cols-2 gap-x-6 gap-y-1 text-slate-600">
              {ATTENDANCE_STATUSES.map((s) => (
                <li key={s} className="flex justify-between">
                  <span>{ATTENDANCE_LABELS[s]}</span>
                  <span>{details[s]}</span>
                </li>
              ))}
              <li className="flex justify-between">
                <span>Hours</span>
                <span>{formatHours(details.minutes)}</span>
              </li>
            </ul>
            {details.unmarked > 0 && !payment && (
              <p className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-amber-900">
                {details.unmarked} {details.unmarked === 1 ? "day is" : "days are"} not marked and will not be paid. Fill them in under{" "}
                <Link href={`/${tenantSlug}/staff/attendance`} className="font-medium underline">
                  Attendance
                </Link>
                .
              </p>
            )}
            {person.payType === "hour" && details.minutes === 0 && !payment && (
              <p className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-amber-900">No hours are written down, so nothing was earned yet.</p>
            )}
            {payment ? (
              <div className="flex flex-col gap-3">
                <p className="text-base font-semibold text-slate-900">
                  Paid {formatCurrency(payment.net, tenant.currency)} on {formatDay(payment.paidOn)}
                </p>
                <Link href={`/${tenantSlug}/staff/salary/slips/${payment.id}`} className={buttonVariants("outline", "md", "self-start")}>
                  Salary slip
                </Link>
                <DetailsPanel label="Cancel this salary">
                  <ActionForm action={cancelSalaryAction.bind(null, ...target, payment.id)} submit="Cancel salary" variant="destructive" size="sm">
                    <p className="text-xs text-slate-500">For mistakes only. You can then change the days and pay again.</p>
                    <Input name="reason" placeholder="Reason" aria-label="Reason" required />
                  </ActionForm>
                </DetailsPanel>
              </div>
            ) : (
              <>
                <p className="flex justify-between border-t border-slate-200 pt-3 text-base font-semibold text-slate-900">
                  <span>Earned</span>
                  <span>{money(earned)}</span>
                </p>
                {payable ? (
                  <ActionForm key={`${earned}:${advances}`} action={paySalaryAction.bind(null, ...target, month)} submit="Mark as paid">
                    <input type="hidden" name="earned" value={fromPaise(earned)} />
                    <div className="grid grid-cols-2 gap-3">
                      <FormField label="Extra (overtime, bonus)" htmlFor="extra">
                        <Input id="extra" name="extra" inputMode="decimal" defaultValue="0" required />
                      </FormField>
                      <FormField label="Other deduction" htmlFor="deduction">
                        <Input id="deduction" name="deduction" inputMode="decimal" defaultValue="0" required />
                      </FormField>
                      <FormField label={`Take off advances (open: ${money(advances)})`} htmlFor="advance">
                        <Input id="advance" name="advance" inputMode="decimal" defaultValue={fromPaise(Math.max(0, Math.min(advances, earned)))} required />
                      </FormField>
                      <FormField label="Paid by" htmlFor="method">
                        <Select id="method" name="method" defaultValue="bank">
                          <option value="bank">Bank</option>
                          <option value="upi">UPI</option>
                          <option value="cash">Cash</option>
                        </Select>
                      </FormField>
                      <FormField label="Paid on" htmlFor="paidOn">
                        <Input id="paidOn" name="paidOn" type="date" defaultValue={today} required />
                      </FormField>
                      <FormField label="Note (optional)" htmlFor="note">
                        <Input id="note" name="note" />
                      </FormField>
                    </div>
                    <p className="text-xs text-slate-500">This only writes the payment down. You send the money yourself.</p>
                  </ActionForm>
                ) : (
                  <p className="text-slate-500">You can pay this month once it is over. Until then, give an advance.</p>
                )}
              </>
            )}
          </CardContent>
        </Card>
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Give an advance</CardTitle>
            </CardHeader>
            <CardContent>
              <ActionForm action={advanceAction.bind(null, ...target)} submit="Write down advance">
                <div className="grid grid-cols-2 gap-3">
                  <FormField label="Amount (₹)" htmlFor="amount">
                    <Input id="amount" name="amount" inputMode="decimal" required />
                  </FormField>
                  <FormField label="Given on" htmlFor="advanceOn">
                    <Input id="advanceOn" name="paidOn" type="date" defaultValue={today} required />
                  </FormField>
                </div>
                <Input name="note" placeholder="Note (optional)" aria-label="Note" />
              </ActionForm>
              <p className="mt-2 text-xs text-slate-500">Cash from the drawer? Write it in the note when you close the shift.</p>
            </CardContent>
          </Card>
          <DetailsPanel label="Change details or pay">
            <ActionForm action={saveEmployeeAction.bind(null, ...target)} submit="Save" successMessage="Saved">
              <EmployeeFields person={person} logins={logins} today={today} />
            </ActionForm>
          </DetailsPanel>
        </div>
      </div>

      {history.advances.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-slate-900">Advances</h2>
          <DataTable
            rowKey={(a) => a.id}
            rows={history.advances}
            columns={[
              { header: "Given on", cell: (a) => formatDay(a.paidOn) },
              { header: "Amount", cell: (a) => formatCurrency(a.amount, tenant.currency) },
              { header: "Note", cell: (a) => a.note ?? "" },
              {
                header: "",
                cell: (a) =>
                  a.cancelledAt ? (
                    "Cancelled"
                  ) : (
                    <ActionForm action={cancelAdvanceAction.bind(null, ...target, a.id)} submit="Cancel" variant="ghost" size="sm" confirm="Cancel this advance? Do this only if it was entered wrongly." />
                  ),
              },
            ]}
          />
        </section>
      )}
      {history.payments.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-slate-900">Paid salaries</h2>
          <DataTable
            rowKey={(p) => p.id}
            rows={history.payments}
            columns={[
              {
                header: "Month",
                cell: (p) => (
                  <Link href={`/${tenantSlug}/staff/salary/slips/${p.id}`} className="font-medium text-accent hover:underline">
                    {monthName(p.month)}
                  </Link>
                ),
              },
              { header: "Paid", cell: (p) => formatCurrency(p.net, tenant.currency) },
              { header: "On", cell: (p) => formatDay(p.paidOn) },
              { header: "", cell: (p) => (p.cancelledAt ? `Cancelled: ${p.cancelReason}` : "") },
            ]}
          />
        </section>
      )}
    </div>
  );
}
