import Link from "next/link";
import { attendanceAction, clockAction } from "@/app/[tenantSlug]/staff/people-actions";
import { MarkRows } from "@/app/[tenantSlug]/staff/attendance/mark-rows";
import { ActionForm } from "@/components/ui/action-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { getAttendance, getEmployees, getMyClock } from "@/db/queries/attendance";
import { businessDate } from "@/db/tx";
import { addDays, clockTime, isDay } from "@/lib/day";
import { formatDay } from "@/lib/format";
import { ATTENDANCE_LABELS, formatHours } from "@/lib/payroll";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/tenant-context";

export default async function AttendancePage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ day?: string }>;
}) {
  const { tenantSlug } = await params;
  const { day: asked } = await searchParams;
  const { tenant, role, outlet, userId } = await requirePermission(tenantSlug, "clock");
  const today = businessDate(tenant.timezone);
  const day = isDay(asked) && asked <= today ? asked : today;
  const marks = can(role, "attendance");
  const [mine, people] = await Promise.all([getMyClock(tenant.id, userId), marks ? getEmployees(outlet.id, day, day) : []]);
  const rows = await getAttendance(people.map((p) => p.id), day, day);
  const time = (at: Date | null) => (at ? clockTime(at, tenant.timezone) : "—");
  const link = (to: string) => `/${tenantSlug}/staff/attendance?day=${to}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Attendance" description={outlet.name} />

      {mine && (
        <Card className="max-w-md">
          <CardHeader>
            <CardTitle>{mine.open ? `You are at work since ${time(mine.open.clockIn)}` : "You are not clocked in"}</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm
              key={mine.open ? "out" : "in"}
              action={clockAction.bind(null, tenantSlug, outlet.id, mine.open ? "out" : "in")}
              submit={mine.open ? "Clock out" : "Clock in"}
              variant={mine.open ? "outline" : "primary"}
              size="lg"
            />
          </CardContent>
        </Card>
      )}
      {!mine && !marks && (
        <p className="text-sm text-slate-600">Your login is not on the salary list yet, so you cannot clock in here. Please ask the owner.</p>
      )}

      {marks && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">Everybody at {outlet.name}</h2>
            <div className="flex flex-wrap items-center gap-2">
              <Link href={link(addDays(day, -1))} className={buttonVariants("outline", "md")}>
                Day before
              </Link>
              <form className="flex gap-2">
                <Input key={day} type="date" name="day" defaultValue={day} max={today} aria-label="Day" className="w-auto" />
                <Button type="submit" variant="outline">
                  Show
                </Button>
              </form>
              {day < today && (
                <Link href={link(addDays(day, 1))} className={buttonVariants("outline", "md")}>
                  Next day
                </Link>
              )}
            </div>
          </div>
          {people.length === 0 ? (
            <p className="text-sm text-slate-500">
              Nobody is on the salary list of this outlet for this day.
              {can(role, "payroll") && (
                <>
                  {" "}
                  <Link href={`/${tenantSlug}/staff/salary/new`} className="font-medium text-accent underline">
                    Add the first person
                  </Link>
                </>
              )}
            </p>
          ) : (
            <ActionForm action={attendanceAction.bind(null, tenantSlug, outlet.id, day)} submit="Save this day" successMessage="Saved">
              <MarkRows
                // New rows from the server, for example after a clock-out, must replace what the boxes show.
                key={`${day}:${rows.map((r) => r.updatedAt.getTime()).join()}`}
                rows={people.map((p) => {
                  const row = rows.find((r) => r.employeeId === p.id);
                  return {
                    id: p.id,
                    name: p.name,
                    job: p.job,
                    byHour: p.payType === "hour",
                    status: row?.status ?? "",
                    minutes: row?.minutes ?? null,
                    clock: row?.clockIn ? `${time(row.clockIn)} – ${row.clockOut ? time(row.clockOut) : "at work"}` : null,
                  };
                })}
              />
            </ActionForm>
          )}
        </section>
      )}

      {mine && mine.days.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-slate-900">Your last days</h2>
          <DataTable
            rowKey={(d) => d.id}
            rows={mine.days}
            columns={[
              { header: "Day", cell: (d) => formatDay(d.day) },
              { header: "", cell: (d) => ATTENDANCE_LABELS[d.status] },
              { header: "In", cell: (d) => time(d.clockIn) },
              { header: "Out", cell: (d) => time(d.clockOut) },
              { header: "Hours", cell: (d) => (d.minutes === null ? "—" : formatHours(d.minutes)) },
            ]}
          />
        </section>
      )}
    </div>
  );
}
