import type { plans, subscriptions } from "@/db/schema";
import { addDays, daysBetween } from "@/lib/day";
import { fromPaise, toPaise } from "@/lib/money";

// What a restaurant may do, worked out from dates alone. Nothing here depends
// on a background job having run.

type Subscription = typeof subscriptions.$inferSelect;
type Plan = typeof plans.$inferSelect;
export type Interval = Subscription["interval"];

/** Our own invoices, trials and due dates all follow the Indian calendar. */
export const PLATFORM_TIME_ZONE = "Asia/Kolkata";
/** A renewal invoice is ready this many days before the paid days run out. */
export const RENEWAL_LEAD_DAYS = 3;

export const ACCOUNT_STATUS = {
  trial: { label: "Free trial", tone: "bg-blue-100 text-blue-800" },
  active: { label: "Active", tone: "bg-emerald-100 text-emerald-800" },
  overdue: { label: "Payment overdue", tone: "bg-amber-100 text-amber-800" },
  read_only: { label: "Read-only", tone: "bg-red-100 text-red-800" },
  suspended: { label: "Suspended", tone: "bg-red-100 text-red-800" },
  closed: { label: "Closed", tone: "bg-slate-200 text-slate-700" },
} as const;
export type AccountStatus = keyof typeof ACCOUNT_STATUS;

export function accountStatus(
  tenant: { suspendedAt: Date | null; closedAt: Date | null },
  sub: Pick<Subscription, "isFree" | "paidUntil" | "trialEndsOn" | "cancelledAt">,
  today: string,
  graceDays: number,
): { status: AccountStatus; /** First day this status no longer holds. */ until: string | null } {
  if (tenant.closedAt) return { status: "closed", until: null };
  if (tenant.suspendedAt) return { status: "suspended", until: null };
  if (sub.isFree) return { status: "active", until: null };
  if (!sub.paidUntil) {
    return today < sub.trialEndsOn ? { status: "trial", until: sub.trialEndsOn } : { status: "read_only", until: null };
  }
  if (today < sub.paidUntil) return { status: "active", until: sub.paidUntil };
  const graceEnds = addDays(sub.paidUntil, graceDays);
  if (!sub.cancelledAt && today < graceEnds) return { status: "overdue", until: graceEnds };
  return { status: "read_only", until: null };
}

/** Before GST, in rupees. Null means it has to be agreed first. */
export function planPrice(plan: Pick<Plan, "monthlyPrice" | "yearlyPrice">, interval: Interval) {
  return interval === "yearly" ? plan.yearlyPrice : plan.monthlyPrice;
}

/** What the unused days of a paid period are worth, in paise, rounded down. */
export function unusedCredit(paid: { price: string; periodStart: string; periodEnd: string }, today: string) {
  const total = daysBetween(paid.periodStart, paid.periodEnd);
  const left = Math.min(Math.max(daysBetween(today, paid.periodEnd), 0), total);
  return total > 0 ? Math.floor((toPaise(paid.price) * left) / total) : 0;
}

export function invoiceAmounts(pricePaise: number, creditPaise: number, gst: { rate: number; sameState: boolean } | null) {
  const taxable = pricePaise - creditPaise;
  const half = gst?.sameState ? Math.round((taxable * gst.rate) / 2) : 0;
  const igst = gst && !gst.sameState ? Math.round(taxable * gst.rate) : 0;
  return {
    price: fromPaise(pricePaise),
    credit: fromPaise(creditPaise),
    taxable: fromPaise(taxable),
    cgst: fromPaise(half),
    sgst: fromPaise(half),
    igst: fromPaise(igst),
    total: fromPaise(taxable + 2 * half + igst),
  };
}

/** Bigger plan, or the same plan for longer: that starts at once. Everything else waits for the period to end. */
export function isUpgrade(from: { rank: number; interval: Interval }, to: { rank: number; interval: Interval }) {
  return to.rank > from.rank || (to.rank === from.rank && from.interval === "monthly" && to.interval === "yearly");
}
