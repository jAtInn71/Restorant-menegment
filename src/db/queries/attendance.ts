import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { attendance, employees, memberships, salaryPayments, users } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { businessDate, type Actor, type Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import type { AttendanceStatus } from "@/lib/payroll";

export type Employee = typeof employees.$inferSelect;
export type EmployeeInput = Pick<Employee, "name" | "phone" | "job" | "payType" | "payRate" | "joinedOn" | "leftOn" | "userId">;
/** Longer than any shift. After this, somebody forgot to clock out. */
const LONGEST_SHIFT_HOURS = 18;
const monthOf = (day: string) => `${day.slice(0, 8)}01`;

export async function saveEmployee(actor: Actor, employeeId: string | null, data: EmployeeInput) {
  return db.transaction(async (tx) => {
    if (data.userId) {
      const [member] = await tx
        .select({ role: memberships.role })
        .from(memberships)
        .where(and(eq(memberships.tenantId, actor.tenantId), eq(memberships.userId, data.userId)));
      if (!member || member.role === "customer") throw new AppError("This login is not on your team");
      const [taken] = await tx
        .select({ id: employees.id, name: employees.name })
        .from(employees)
        .where(and(eq(employees.tenantId, actor.tenantId), eq(employees.userId, data.userId)));
      if (taken && taken.id !== employeeId) throw new AppError(`This login already belongs to ${taken.name}`);
    }
    if (!employeeId) {
      const [created] = await tx.insert(employees).values({ ...data, tenantId: actor.tenantId, outletId: actor.outletId }).returning();
      await logAudit(tx, actor, "employee.save", `Added ${created.name} to the salary list`);
      return created;
    }
    const before = await lockEmployee(tx, actor, employeeId);
    const [saved] = await tx.update(employees).set({ ...data, updatedAt: new Date() }).where(eq(employees.id, employeeId)).returning();
    const pay = before.payRate !== saved.payRate || before.payType !== saved.payType;
    await logAudit(tx, actor, "employee.save", `Changed ${pay ? "the pay" : "the details"} of ${saved.name}`);
    return saved;
  });
}

export async function lockEmployee(tx: Tx, actor: Pick<Actor, "tenantId" | "outletId">, employeeId: string) {
  const [employee] = await tx
    .select()
    .from(employees)
    .where(and(eq(employees.id, employeeId), eq(employees.tenantId, actor.tenantId), eq(employees.outletId, actor.outletId)))
    .for("update");
  if (!employee) throw new AppError("This person was not found at this outlet");
  return employee;
}

/** People of an outlet who worked there on at least one day of the period. */
export async function getEmployees(outletId: string, from: string, to: string) {
  return db
    .select()
    .from(employees)
    .where(and(eq(employees.outletId, outletId), lte(employees.joinedOn, to), or(isNull(employees.leftOn), gte(employees.leftOn, from))))
    .orderBy(asc(employees.name));
}

export async function getEmployee(actor: Actor, employeeId: string) {
  const [employee] = await db
    .select()
    .from(employees)
    .where(and(eq(employees.id, employeeId), eq(employees.tenantId, actor.tenantId), eq(employees.outletId, actor.outletId)));
  return employee ?? null;
}

/** Team logins that do not belong to anybody on the salary list yet, except `keep`. */
export async function getFreeLogins(tenantId: string, keep?: string | null) {
  const rows = await db
    .select({ id: users.id, name: users.name, email: users.email, employeeId: employees.id })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .leftJoin(employees, and(eq(employees.userId, users.id), eq(employees.tenantId, tenantId)))
    .where(and(eq(memberships.tenantId, tenantId), sql`${memberships.role} <> 'customer'`))
    .orderBy(asc(users.name));
  return rows.filter((r) => !r.employeeId || r.id === keep).map((r) => ({ id: r.id, name: r.name ?? r.email ?? "—" }));
}

// ============ Clock ============

const openShift = (employeeId: string) =>
  and(
    eq(attendance.employeeId, employeeId),
    isNotNull(attendance.clockIn),
    isNull(attendance.clockOut),
    sql`${attendance.clockIn} > now() - make_interval(hours => ${LONGEST_SHIFT_HOURS})`,
  );

/** What the person who is logged in sees about their own day. */
export async function getMyClock(tenantId: string, userId: string) {
  const [employee] = await db.select().from(employees).where(and(eq(employees.tenantId, tenantId), eq(employees.userId, userId)));
  if (!employee) return null;
  const [open] = await db.select().from(attendance).where(openShift(employee.id));
  const days = await db.select().from(attendance).where(eq(attendance.employeeId, employee.id)).orderBy(desc(attendance.day)).limit(14);
  return { employee, open: open ?? null, days };
}

/**
 * Clocks in, or out when a shift is running. Coming back after a break the same
 * day adds to the hours already worked. `want` is what the button said, so
 * pressing it twice does not clock out again.
 */
export async function clock(actor: Pick<Actor, "tenantId" | "userId">, timeZone: string, want: "in" | "out") {
  return db.transaction(async (tx) => {
    const [employee] = await tx
      .select()
      .from(employees)
      .where(and(eq(employees.tenantId, actor.tenantId), eq(employees.userId, actor.userId)))
      .for("update");
    if (!employee) throw new AppError("Your login is not on the salary list. Please ask the owner");
    const today = businessDate(timeZone);
    const [open] = await tx.select().from(attendance).where(openShift(employee.id));
    const now = new Date();
    if (want === "out") {
      if (!open) return null;
      const minutes = Math.min(1440, (open.minutes ?? 0) + Math.round((now.getTime() - open.clockIn!.getTime()) / 60_000));
      const [row] = await tx
        .update(attendance)
        .set({ clockOut: now, minutes, updatedAt: now, updatedBy: actor.userId })
        .where(eq(attendance.id, open.id))
        .returning();
      return row;
    }
    if (open) return open;
    if (employee.leftOn && employee.leftOn < today) throw new AppError("You are no longer on the salary list");
    await assertUnpaid(tx, [employee.id], today);
    const start = { status: "present" as const, clockIn: now, clockOut: null, updatedAt: now, updatedBy: actor.userId };
    const [row] = await tx
      .insert(attendance)
      .values({ ...start, tenantId: actor.tenantId, employeeId: employee.id, day: today })
      .onConflictDoUpdate({ target: [attendance.employeeId, attendance.day], set: start })
      .returning();
    return row;
  });
}

// ============ Written down by a manager ============

async function assertUnpaid(tx: Tx, employeeIds: string[], day: string) {
  const [paid] = await tx
    .select({ name: employees.name })
    .from(salaryPayments)
    .innerJoin(employees, eq(employees.id, salaryPayments.employeeId))
    .where(and(inArray(salaryPayments.employeeId, employeeIds), eq(salaryPayments.month, monthOf(day)), isNull(salaryPayments.cancelledAt)))
    .limit(1);
  if (paid) throw new AppError(`The salary of ${paid.name} for this month is already paid. Cancel it first to change the days`);
}

export type DayMark = { employeeId: string; status: AttendanceStatus | null; minutes: number | null };

/** The whole outlet for one day. Only rows that really change are written. */
export async function saveAttendance(actor: Actor, timeZone: string, day: string, marks: DayMark[]) {
  if (day > businessDate(timeZone)) throw new AppError("This day has not come yet");
  await db.transaction(async (tx) => {
    const ids = marks.map((m) => m.employeeId);
    if (ids.length === 0) return;
    const people = await tx
      .select()
      .from(employees)
      .where(and(eq(employees.outletId, actor.outletId), inArray(employees.id, ids)))
      .orderBy(asc(employees.id))
      .for("update");
    const before = await tx.select().from(attendance).where(and(eq(attendance.day, day), inArray(attendance.employeeId, ids)));
    const changes = marks.flatMap((mark) => {
      const person = people.find((p) => p.id === mark.employeeId);
      if (!person) throw new AppError("Somebody on this list does not work at this outlet");
      if (day < person.joinedOn || (person.leftOn && day > person.leftOn)) throw new AppError(`${person.name} did not work here on this day`);
      const old = before.find((b) => b.employeeId === mark.employeeId);
      const same = (old?.status ?? null) === mark.status && (old?.minutes ?? null) === mark.minutes;
      return same ? [] : [{ mark, person, old }];
    });
    if (changes.length === 0) return;
    await assertUnpaid(tx, changes.map((c) => c.person.id), day);
    for (const { mark, old } of changes) {
      if (!mark.status) {
        if (old) await tx.delete(attendance).where(eq(attendance.id, old.id));
        continue;
      }
      const values = { status: mark.status, minutes: mark.minutes, updatedAt: new Date(), updatedBy: actor.userId };
      await tx
        .insert(attendance)
        .values({ ...values, tenantId: actor.tenantId, employeeId: mark.employeeId, day })
        .onConflictDoUpdate({ target: [attendance.employeeId, attendance.day], set: values });
    }
    const changed = changes.filter((c) => c.old);
    if (changed.length > 0) {
      await logAudit(tx, actor, "attendance.change", `Changed the attendance of ${changed.map((c) => c.person.name).join(", ")} on ${day}`);
    }
  });
}

export async function getAttendance(employeeIds: string[], from: string, to: string) {
  if (employeeIds.length === 0) return [];
  return db
    .select()
    .from(attendance)
    .where(and(inArray(attendance.employeeId, employeeIds), gte(attendance.day, from), lte(attendance.day, to)))
    .orderBy(asc(attendance.day));
}
