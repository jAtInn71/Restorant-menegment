import { and, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { attendance, employees, outlets, salaryAdvances, salaryPayments } from "@/db/schema";
import { lockEmployee, type Employee } from "@/db/queries/attendance";
import { logAudit } from "@/db/queries/audit";
import { businessDate, type Actor, type Tx } from "@/db/tx";
import { addDays, addMonths, daysBetween } from "@/lib/day";
import { AppError } from "@/lib/errors";
import { fromPaise, toPaise } from "@/lib/money";
import { salaryEarned, type SalaryDetails } from "@/lib/payroll";
import { isUuid } from "@/lib/utils";

/** `month` is always its first day. */
export const monthEnd = (month: string) => addDays(addMonths(month, 1), -1);

/** Counts what was written down into the numbers a salary is worked out from. */
export function countDays(
  person: Employee,
  month: string,
  days: Pick<typeof attendance.$inferSelect, "day" | "status" | "minutes">[],
): SalaryDetails {
  const last = monthEnd(month);
  const from = person.joinedOn > month ? person.joinedOn : month;
  const to = person.leftOn && person.leftOn < last ? person.leftOn : last;
  const own = days.filter((d) => d.day >= from && d.day <= to);
  const count = (status: string) => own.filter((d) => d.status === status).length;
  return {
    name: person.name,
    job: person.job,
    payType: person.payType,
    payRate: person.payRate,
    daysInMonth: daysBetween(month, last) + 1,
    present: count("present"),
    half: count("half"),
    leave: count("leave"),
    off: count("off"),
    absent: count("absent"),
    minutes: own.reduce((sum, d) => sum + (d.minutes ?? 0), 0),
    unmarked: Math.max(0, daysBetween(from, to) + 1 - own.length),
  };
}

/** Advances not taken off a salary yet, in paise. */
async function openAdvances(tx: Pick<Tx, "select">, employeeIds: string[]) {
  const left = new Map(employeeIds.map((id) => [id, 0]));
  if (employeeIds.length === 0) return left;
  const given = await tx
    .select({ id: salaryAdvances.employeeId, sum: sql<string>`SUM(${salaryAdvances.amount})` })
    .from(salaryAdvances)
    .where(and(inArray(salaryAdvances.employeeId, employeeIds), isNull(salaryAdvances.cancelledAt)))
    .groupBy(salaryAdvances.employeeId);
  const taken = await tx
    .select({ id: salaryPayments.employeeId, sum: sql<string>`SUM(${salaryPayments.advance})` })
    .from(salaryPayments)
    .where(and(inArray(salaryPayments.employeeId, employeeIds), isNull(salaryPayments.cancelledAt)))
    .groupBy(salaryPayments.employeeId);
  given.forEach((g) => left.set(g.id, toPaise(g.sum)));
  taken.forEach((t) => left.set(t.id, (left.get(t.id) ?? 0) - toPaise(t.sum)));
  return left;
}

/** Everybody of the outlet for one month: worked out so far, and the payment once made. Amounts in paise. */
export async function getSalaries(people: Employee[], month: string) {
  const ids = people.map((p) => p.id);
  if (ids.length === 0) return [];
  const [days, paid, advances] = await Promise.all([
    db.select().from(attendance).where(and(inArray(attendance.employeeId, ids), gte(attendance.day, month), lte(attendance.day, monthEnd(month)))),
    db
      .select()
      .from(salaryPayments)
      .where(and(inArray(salaryPayments.employeeId, ids), eq(salaryPayments.month, month), isNull(salaryPayments.cancelledAt))),
    openAdvances(db, ids),
  ]);
  return people.map((person) => {
    const details = countDays(person, month, days.filter((d) => d.employeeId === person.id));
    return {
      person,
      details,
      earned: salaryEarned(details),
      advances: advances.get(person.id) ?? 0,
      payment: paid.find((p) => p.employeeId === person.id) ?? null,
    };
  });
}

export async function giveAdvance(actor: Actor, employeeId: string, input: { amount: number; paidOn: string; note: string | null; requestKey?: string }) {
  return db.transaction(async (tx) => {
    const person = await lockEmployee(tx, actor, employeeId);
    const [row] = await tx
      .insert(salaryAdvances)
      .values({ ...input, amount: input.amount.toFixed(2), tenantId: actor.tenantId, employeeId, createdBy: actor.userId })
      .onConflictDoNothing()
      .returning();
    if (row) await logAudit(tx, actor, "salary.advance", `Gave ${person.name} an advance of ₹${row.amount}`);
  });
}

export async function cancelAdvance(actor: Actor, employeeId: string, advanceId: string) {
  return db.transaction(async (tx) => {
    const person = await lockEmployee(tx, actor, employeeId);
    const [row] = await tx
      .select()
      .from(salaryAdvances)
      .where(and(eq(salaryAdvances.id, advanceId), eq(salaryAdvances.employeeId, employeeId), isNull(salaryAdvances.cancelledAt)));
    if (!row) throw new AppError("This advance was not found");
    if ((await openAdvances(tx, [employeeId])).get(employeeId)! < toPaise(row.amount)) {
      throw new AppError("This advance was already taken off a salary. Cancel that salary first");
    }
    await tx.update(salaryAdvances).set({ cancelledAt: new Date() }).where(eq(salaryAdvances.id, advanceId));
    await logAudit(tx, actor, "salary.advance_cancel", `Cancelled an advance of ₹${row.amount} to ${person.name}`);
  });
}

export type SalaryInput = {
  /** What the page showed. If the days changed meanwhile, the person paying must look again. */
  earned: number;
  extra: number;
  deduction: number;
  advance: number;
  method: "cash" | "upi" | "bank";
  paidOn: string;
  note: string | null;
};

export async function paySalary(actor: Actor, timeZone: string, employeeId: string, month: string, input: SalaryInput) {
  return db.transaction(async (tx) => {
    const person = await lockEmployee(tx, actor, employeeId);
    const last = monthEnd(month);
    const today = businessDate(timeZone);
    // Somebody who left can be paid at once.
    if (today <= last && !(person.leftOn && person.leftOn < today)) throw new AppError("This month is not over yet. Give an advance instead");
    if (person.joinedOn > last || (person.leftOn && person.leftOn < month)) throw new AppError(`${person.name} did not work here in this month`);
    const [done] = await tx
      .select({ id: salaryPayments.id })
      .from(salaryPayments)
      .where(and(eq(salaryPayments.employeeId, employeeId), eq(salaryPayments.month, month), isNull(salaryPayments.cancelledAt)));
    if (done) throw new AppError("This salary is already paid");

    const days = await tx
      .select()
      .from(attendance)
      .where(and(eq(attendance.employeeId, employeeId), gte(attendance.day, month), lte(attendance.day, last)));
    const details = countDays(person, month, days);
    const earned = salaryEarned(details);
    if (earned !== toPaise(input.earned)) throw new AppError("The days were changed meanwhile. Reload the page and check the amount");
    const [extra, deduction, advance] = [toPaise(input.extra), toPaise(input.deduction), toPaise(input.advance)];
    const open = (await openAdvances(tx, [employeeId])).get(employeeId)!;
    if (advance > open) throw new AppError(`Only ₹${fromPaise(open)} of advances is still open`);
    const net = earned + extra - deduction - advance;
    if (net < 0) throw new AppError("The deductions are more than the salary");

    const [payment] = await tx
      .insert(salaryPayments)
      .values({
        tenantId: actor.tenantId,
        outletId: actor.outletId,
        employeeId,
        month,
        details,
        earned: fromPaise(earned),
        extra: fromPaise(extra),
        deduction: fromPaise(deduction),
        advance: fromPaise(advance),
        net: fromPaise(net),
        method: input.method,
        paidOn: input.paidOn,
        note: input.note,
        createdBy: actor.userId,
      })
      .returning();
    await logAudit(tx, actor, "salary.pay", `Paid ${person.name} ₹${payment.net} for ${month.slice(0, 7)}`);
    return payment;
  });
}

export async function cancelSalary(actor: Actor, employeeId: string, paymentId: string, reason: string) {
  return db.transaction(async (tx) => {
    const person = await lockEmployee(tx, actor, employeeId);
    const [row] = await tx
      .update(salaryPayments)
      .set({ cancelledAt: new Date(), cancelReason: reason })
      .where(and(eq(salaryPayments.id, paymentId), eq(salaryPayments.employeeId, employeeId), isNull(salaryPayments.cancelledAt)))
      .returning();
    if (!row) throw new AppError("This salary was already cancelled");
    await logAudit(tx, actor, "salary.cancel", `Cancelled the salary of ${person.name} for ${row.month.slice(0, 7)} (₹${row.net}): ${reason}`);
  });
}

export async function getSalaryHistory(employeeId: string) {
  const [advances, payments] = await Promise.all([
    db.select().from(salaryAdvances).where(eq(salaryAdvances.employeeId, employeeId)).orderBy(desc(salaryAdvances.paidOn), desc(salaryAdvances.createdAt)).limit(50),
    db.select().from(salaryPayments).where(eq(salaryPayments.employeeId, employeeId)).orderBy(desc(salaryPayments.month), desc(salaryPayments.createdAt)).limit(50),
  ]);
  return { advances, payments };
}

export async function getSalarySlip(actor: Actor, paymentId: string) {
  if (!isUuid(paymentId)) return null;
  const [row] = await db
    .select({ payment: salaryPayments, outlet: outlets, person: employees })
    .from(salaryPayments)
    .innerJoin(outlets, eq(outlets.id, salaryPayments.outletId))
    .innerJoin(employees, eq(employees.id, salaryPayments.employeeId))
    .where(and(eq(salaryPayments.id, paymentId), eq(salaryPayments.tenantId, actor.tenantId), eq(salaryPayments.outletId, actor.outletId)));
  return row ?? null;
}
