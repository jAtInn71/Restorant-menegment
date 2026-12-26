// Salary arithmetic, in whole paise like all other money.

export const PAY_TYPES = ["month", "day", "hour"] as const;
export type PayType = (typeof PAY_TYPES)[number];
export const PAY_LABELS: Record<PayType, string> = { month: "per month", day: "per day", hour: "per hour" };

export const ATTENDANCE_STATUSES = ["present", "half", "leave", "off", "absent"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];
export const ATTENDANCE_LABELS: Record<AttendanceStatus, string> = {
  present: "Present",
  half: "Half day",
  leave: "Paid leave",
  off: "Weekly off",
  absent: "Absent",
};

/** What a salary was worked out from. Kept with the payment. */
export type SalaryDetails = {
  name: string;
  job: string | null;
  payType: PayType;
  payRate: string;
  daysInMonth: number;
  minutes: number;
  /** Days of the month on which this person worked here but nothing was written down. They are not paid. */
  unmarked: number;
} & Record<AttendanceStatus, number>;

/**
 * - per month: the full amount covers every day of the month, weekly offs too
 * - per day: days worked and paid leave
 * - per hour: the minutes written down
 */
export function salaryEarned(d: SalaryDetails) {
  const rate = Math.round(Number(d.payRate) * 100);
  const worked = d.present + d.leave + d.half / 2;
  if (d.payType === "hour") return Math.round((rate * d.minutes) / 60);
  if (d.payType === "day") return Math.round(rate * worked);
  return Math.round((rate * (worked + d.off)) / d.daysInMonth);
}
export const formatHours = (minutes: number) => `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
