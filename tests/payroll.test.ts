import { describe, expect, it, vi, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { attendance, memberships } from "@/db/schema";
import { clock, getAttendance, getEmployees, getFreeLogins, saveAttendance, saveEmployee, type EmployeeInput } from "@/db/queries/attendance";
import { cancelAdvance, cancelSalary, countDays, getSalaries, giveAdvance, paySalary } from "@/db/queries/salaries";
import { salaryEarned, type SalaryDetails } from "@/lib/payroll";
import { attendanceSchema } from "@/lib/validation";
import { addDays } from "@/lib/day";
import { makeRestaurant, makeUser } from "./helpers";

const TZ = "Asia/Kolkata";
const MONTH = "2026-04-01"; // 30 days, long over
const person = (values: Partial<EmployeeInput> = {}): EmployeeInput => ({
  name: "Ravi", phone: null, job: "Cook", payType: "month", payRate: "15000.00", joinedOn: "2026-01-01", leftOn: null, userId: null, ...values,
});
const details = (values: Partial<SalaryDetails>): SalaryDetails => ({
  name: "Ravi", job: null, payType: "month", payRate: "15000.00", daysInMonth: 30, minutes: 0, unmarked: 0, present: 0, half: 0, leave: 0, off: 0, absent: 0, ...values,
});
async function setup(values: Partial<EmployeeInput> = {}) {
  const r = await makeRestaurant();
  const employee = await saveEmployee(r.actor, null, person(values));
  const mark = (from: string, days: number, status: "present" | "half" | "leave" | "off" | "absent", minutes: number | null = null) =>
    db.insert(attendance).values(
      Array.from({ length: days }, (_, i) => ({ tenantId: r.tenant.id, employeeId: employee.id, day: addDays(from, i), status, minutes })),
    );
  const salary = async () => (await getSalaries([employee], MONTH))[0];
  const pay = (earned: number, more = {}) =>
    paySalary(r.actor, TZ, employee.id, MONTH, { earned, extra: 0, deduction: 0, advance: 0, method: "cash", paidOn: "2026-05-01", note: null, ...more });
  return { ...r, employee, mark, salary, pay };
}
afterEach(() => vi.useRealTimers());

describe("what somebody earned", () => {
  it("covers weekly offs for monthly pay and not absent days", () => {
    expect(salaryEarned(details({ present: 24, off: 4, half: 2 }))).toBe(14_500_00);
    expect(salaryEarned(details({ present: 26, off: 4 }))).toBe(15_000_00);
  });
  it("pays days worked and paid leave by the day, and minutes by the hour", () => {
    expect(salaryEarned(details({ payType: "day", payRate: "500.00", present: 10, half: 1, leave: 1, off: 4 }))).toBe(5750_00);
    expect(salaryEarned(details({ payType: "hour", payRate: "80.00", present: 3, minutes: 1001 }))).toBe(133467);
  });
  it("counts only days on which the person worked here", async () => {
    const { employee } = await setup({ joinedOn: "2026-04-11", leftOn: "2026-04-20" });
    const d = countDays(employee, MONTH, [
      { day: "2026-04-10", status: "present", minutes: 60 }, { day: "2026-04-11", status: "present", minutes: 60 }, { day: "2026-04-21", status: "present", minutes: 60 },
    ]);
    expect(d).toMatchObject({ present: 1, minutes: 60, unmarked: 9, daysInMonth: 30 });
  });
});

describe("the clock", () => {
  const withLogin = async () => {
    const r = await makeRestaurant();
    await db.insert(memberships).values({ tenantId: r.tenant.id, userId: r.user.id, role: "kitchen" });
    return { ...r, employee: await saveEmployee(r.actor, null, person({ userId: r.user.id })) };
  };
  const today = (id: string) => db.select().from(attendance).where(eq(attendance.employeeId, id));

  it("adds up two parts of a day, and a double tap changes nothing", async () => {
    const r = await withLogin();
    await Promise.all([clock(r.actor, TZ, "in"), clock(r.actor, TZ, "in")]);
    const back = (minutes: number) => db.update(attendance).set({ clockIn: new Date(Date.now() - minutes * 60_000) }).where(eq(attendance.employeeId, r.employee.id));
    await back(120);
    await clock(r.actor, TZ, "out");
    expect(await clock(r.actor, TZ, "out")).toBeNull();
    await clock(r.actor, TZ, "in");
    await back(90);
    await clock(r.actor, TZ, "out");
    const rows = await today(r.employee.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "present", minutes: 210 });
  });

  it("starts a new day when somebody forgot to clock out", async () => {
    const r = await withLogin();
    await db.insert(attendance).values({ tenantId: r.tenant.id, employeeId: r.employee.id, day: "2026-06-01", status: "present", clockIn: new Date("2026-06-01T05:00:00Z") });
    await clock(r.actor, TZ, "in");
    const rows = await today(r.employee.id);
    expect(rows).toHaveLength(2);
    expect(rows.find((x) => x.day === "2026-06-01")).toMatchObject({ minutes: null, clockOut: null });
  });

  it("only works for people on the list, and one login belongs to one person", async () => {
    const r = await withLogin();
    const stranger = await makeUser();
    await expect(clock({ ...r.actor, userId: stranger.id }, TZ, "in")).rejects.toThrow("not on the salary list");
    await expect(saveEmployee(r.actor, null, person({ userId: stranger.id }))).rejects.toThrow("not on your team");
    await expect(saveEmployee(r.actor, null, person({ userId: r.user.id }))).rejects.toThrow("already belongs to Ravi");
    expect(await getFreeLogins(r.tenant.id)).toHaveLength(0);
    expect(await getFreeLogins(r.tenant.id, r.user.id)).toHaveLength(1);
  });
});

describe("attendance written by a manager", () => {
  it("saves, changes and clears a day, but never the future or somebody else's staff", async () => {
    const [r, other] = [await setup(), await setup()];
    const save = (day: string, status: "present" | "absent" | null, employeeId = r.employee.id) =>
      saveAttendance(r.actor, TZ, day, [{ employeeId, status, minutes: status === "present" ? 480 : null }]);
    await save("2026-04-02", "present");
    expect(await getAttendance([r.employee.id], MONTH, "2026-04-30")).toMatchObject([{ status: "present", minutes: 480 }]);
    await save("2026-04-02", "absent");
    expect(await getAttendance([r.employee.id], MONTH, "2026-04-30")).toMatchObject([{ status: "absent", minutes: null }]);
    await save("2026-04-02", null);
    expect(await getAttendance([r.employee.id], MONTH, "2026-04-30")).toHaveLength(0);
    await expect(save("2999-01-01", "present")).rejects.toThrow("not come yet");
    await expect(save("2025-12-31", "present")).rejects.toThrow("did not work here");
    await expect(save("2026-04-02", "present", other.employee.id)).rejects.toThrow("does not work at this outlet");
    expect(await getEmployees(r.outlet.id, MONTH, "2026-04-30")).toHaveLength(1);
  });

  it.each([["8", 480], ["7.5", 450], ["7:30", 450], ["", null], ["25", "error"], ["-1", "error"], ["8:75", "error"]])("reads %s hours", (text, minutes) => {
    const result = attendanceSchema.safeParse({ day: MONTH, marks: [{ employeeId: crypto.randomUUID(), status: "present", minutes: text }] });
    expect(result.success ? result.data.marks[0].minutes : "error").toBe(minutes);
  });
});

describe("paying a salary", () => {
  it("takes off advances and keeps its own numbers", async () => {
    const r = await setup();
    await r.mark("2026-04-01", 26, "present");
    await r.mark("2026-04-27", 4, "off");
    await giveAdvance(r.actor, r.employee.id, { amount: 2000, paidOn: "2026-04-10", note: null, requestKey: "same-key-1" });
    await giveAdvance(r.actor, r.employee.id, { amount: 2000, paidOn: "2026-04-10", note: null, requestKey: "same-key-1" });
    expect(await r.salary()).toMatchObject({ earned: 15_000_00, advances: 2000_00, payment: null });
    await expect(r.pay(15000, { advance: 2001 })).rejects.toThrow("Only ₹2000.00");
    await expect(r.pay(15000, { deduction: 15001 })).rejects.toThrow("more than the salary");
    await expect(r.pay(14000)).rejects.toThrow("changed meanwhile");
    expect(await r.pay(15000, { extra: 500, advance: 1500 })).toMatchObject({ net: "14000.00" });
    await saveEmployee(r.actor, r.employee.id, person({ payRate: "20000.00" }));
    expect(await r.salary()).toMatchObject({ advances: 500_00, payment: { earned: "15000.00", details: { payRate: "15000.00" } } });
  });

  it("pays a month once, locks its days, and can be cancelled", async () => {
    const r = await setup();
    await r.mark("2026-04-01", 30, "present");
    await giveAdvance(r.actor, r.employee.id, { amount: 1000, paidOn: "2026-04-10", note: null });
    const results = await Promise.allSettled([r.pay(15000, { advance: 1000 }), r.pay(15000, { advance: 1000 })]);
    const paid = results.flatMap((x) => (x.status === "fulfilled" ? [x.value] : []));
    expect(paid).toHaveLength(1);
    const change = () => saveAttendance(r.actor, TZ, "2026-04-05", [{ employeeId: r.employee.id, status: "absent", minutes: null }]);
    await expect(change()).rejects.toThrow("already paid");
    const [advance] = (await import("@/db/queries/salaries").then((m) => m.getSalaryHistory(r.employee.id))).advances;
    await expect(cancelAdvance(r.actor, r.employee.id, advance.id)).rejects.toThrow("already taken off");
    await cancelSalary(r.actor, r.employee.id, paid[0].id, "wrong month");
    await change();
    expect(await r.salary()).toMatchObject({ earned: 14_500_00, advances: 1000_00, payment: null });
  });

  it("waits for the end of the month, except for people who left", async () => {
    vi.useFakeTimers({ now: new Date("2026-04-20T10:00:00Z"), toFake: ["Date"] });
    const r = await setup();
    await expect(r.pay(0)).rejects.toThrow("not over yet");
    await saveEmployee(r.actor, r.employee.id, person({ leftOn: "2026-04-15" }));
    expect(await r.pay(0)).toMatchObject({ net: "0.00" });
  });

  it("stays inside one restaurant and outlet", async () => {
    const [r, other] = [await setup(), await setup()];
    await expect(paySalary(other.actor, TZ, r.employee.id, MONTH, { earned: 0, extra: 0, deduction: 0, advance: 0, method: "cash", paidOn: MONTH, note: null })).rejects.toThrow("not found");
    await expect(saveEmployee(other.actor, r.employee.id, person())).rejects.toThrow("not found");
  });
});
