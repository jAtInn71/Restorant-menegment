"use server";

import { redirect } from "next/navigation";
import { clock, saveAttendance, saveEmployee } from "@/db/queries/attendance";
import { cancelAdvance, cancelSalary, giveAdvance, paySalary } from "@/db/queries/salaries";
import type { FormActionState } from "@/lib/action-state";
import { AppError } from "@/lib/errors";
import { perform, submit } from "@/lib/staff-action";
import {
  advanceSchema,
  attendanceSchema,
  employeeSchema,
  flattenZodErrors,
  monthSchema,
  reasonFormSchema,
  salarySchema,
} from "@/lib/validation";

export async function clockAction(slug: string, outletId: string, want: "in" | "out"): Promise<FormActionState> {
  if (want !== "in" && want !== "out") return { error: "Unknown step" };
  return perform(slug, "clock", outletId, ({ tenant, actor }) => clock(actor, tenant.timezone, want));
}

export async function attendanceAction(slug: string, outletId: string, day: string, _prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const ids = formData.getAll("employeeId");
  const [statuses, minutes] = [formData.getAll("status"), formData.getAll("hours")];
  const parsed = attendanceSchema.safeParse({
    day,
    marks: ids.map((employeeId, i) => ({ employeeId, status: statuses[i], minutes: minutes[i] })),
  });
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  return perform(slug, "attendance", outletId, ({ tenant, actor }) => saveAttendance(actor, tenant.timezone, parsed.data.day, parsed.data.marks));
}

export async function saveEmployeeAction(slug: string, outletId: string, employeeId: string | null, _prev: FormActionState, formData: FormData) {
  let id = employeeId;
  const result = await submit(slug, "payroll", outletId, employeeSchema, formData, async ({ actor }, data) => {
    id = (await saveEmployee(actor, employeeId, data)).id;
  });
  if (result?.ok && !employeeId) redirect(`/${slug}/staff/salary/${id}`);
  return result;
}

export async function advanceAction(slug: string, outletId: string, employeeId: string, _prev: FormActionState, formData: FormData) {
  return submit(slug, "payroll", outletId, advanceSchema, formData, ({ actor }, data) => giveAdvance(actor, employeeId, data));
}

export async function cancelAdvanceAction(slug: string, outletId: string, employeeId: string, advanceId: string): Promise<FormActionState> {
  return perform(slug, "payroll", outletId, ({ actor }) => cancelAdvance(actor, employeeId, advanceId));
}

export async function paySalaryAction(slug: string, outletId: string, employeeId: string, month: string, _prev: FormActionState, formData: FormData) {
  return submit(slug, "payroll", outletId, salarySchema, formData, ({ tenant, actor }, data) => {
    if (!monthSchema.safeParse(month).success) throw new AppError("Choose a month");
    return paySalary(actor, tenant.timezone, employeeId, month, data);
  });
}

export async function cancelSalaryAction(slug: string, outletId: string, employeeId: string, paymentId: string, _prev: FormActionState, formData: FormData) {
  return submit(slug, "payroll", outletId, reasonFormSchema, formData, ({ actor }, data) => cancelSalary(actor, employeeId, paymentId, data.reason));
}
