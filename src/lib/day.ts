/** A real calendar date: "2026-02-31" would otherwise reach the database and fail. */
export function isDay(value: string | undefined | null): value is string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? "")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value!);
}

const toDate = (day: string) => new Date(`${day}T00:00:00Z`);
const toDay = (date: Date) => date.toISOString().slice(0, 10);

export function addDays(day: string, days: number) {
  const date = toDate(day);
  date.setUTCDate(date.getUTCDate() + days);
  return toDay(date);
}

/** Days from one date to a later one; negative when it is earlier. */
export const daysBetween = (from: string, to: string) => Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86_400_000);

/** `anchor` is the wanted day of the month, so 31 January goes to 28 February and then back to 31 March. */
export function addMonths(day: string, months: number, anchor = Number(day.slice(8))) {
  const [year, month] = day.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return toDay(new Date(Date.UTC(year, month - 1 + months, Math.min(anchor, lastDay))));
}

/** The moment a clock at the restaurant shows this day and time ("19:30"). */
export function localTime(day: string, time: string, timeZone: string) {
  const asUtc = Date.parse(`${day}T${time}:00Z`);
  const shown = (at: number) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    }).formatToParts(at);
    const n = (type: string) => Number(parts.find((p) => p.type === type)!.value);
    return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"));
  };
  // The second round settles days on which the clock changes.
  const first = asUtc - (shown(asUtc) - asUtc);
  return new Date(first - (shown(first) - asUtc));
}

/** "19:30" on the restaurant's clock. */
export const clockTime = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
