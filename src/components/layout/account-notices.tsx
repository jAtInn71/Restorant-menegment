import type { ReactNode } from "react";
import Link from "next/link";
import { leaveSupportView } from "@/app/admin/restaurants/actions";
import { SubmitButton } from "@/components/ui/submit-button";
import { getCurrentAnnouncements } from "@/db/queries/restaurants";
import type { getSupportSession } from "@/db/queries/support";
import { getUsage, type Account } from "@/db/queries/subscriptions";
import { daysBetween } from "@/lib/day";
import { formatDateTime, formatDay } from "@/lib/format";
import type { StaffRole } from "@/lib/permissions";

const TONES = {
  info: "bg-blue-50 text-blue-900",
  warn: "bg-amber-50 text-amber-900",
  stop: "bg-red-50 text-red-900",
};

function Notice({ tone, className = "", children }: { tone: keyof typeof TONES; className?: string; children: ReactNode }) {
  return <div className={`rounded-[var(--radius-md)] p-3 text-sm ${TONES[tone]} ${className}`}>{children}</div>;
}

/** Everything the team should know about the account itself, above every staff screen. */
export async function AccountNotices({
  tenant,
  account,
  role,
  support,
}: {
  tenant: { id: string; slug: string; name: string; approval: string };
  account: Account;
  role: StaffRole;
  support: Awaited<ReturnType<typeof getSupportSession>>;
}) {
  const { status, until, today, sub, plan } = account;
  const isOwner = role === "owner";
  const [news, usage] = [await getCurrentAnnouncements(), isOwner && plan.maxOrders !== null ? await getUsage(tenant.id) : null];
  const pay = isOwner && (
    <Link href={`/${tenant.slug}/owner/subscription`} className="font-medium underline">
      Open subscription
    </Link>
  );
  const daysLeft = until ? daysBetween(today, until) : 0;
  const orderShare = usage && plan.maxOrders ? usage.orders / plan.maxOrders : 0;

  const notices: ReactNode[] = [
    support && (
      <Notice key="support" tone="stop">
        <form action={leaveSupportView} className="flex flex-wrap items-center justify-between gap-2">
          <span>
            Support view of {tenant.name}. You can look, but not change anything. Ends {formatDateTime(support.expiresAt)}.
          </span>
          <SubmitButton size="sm" variant="outline">
            Leave
          </SubmitButton>
        </form>
      </Notice>
    ),
    ...news.map((n) => (
      <Notice key={n.id} tone="info">
        {n.message}
      </Notice>
    )),
    status === "read_only" && (
      <Notice key="account" tone="stop">
        <strong>This account is read-only.</strong> {sub.paidUntil ? "The plan is not paid." : "The free trial has ended."} You can
        see everything and finish open orders, but new orders and changes are switched off.{" "}
        {pay || "Please tell the owner."}
      </Notice>
    ),
    status === "overdue" && (
      <Notice key="account" tone="warn">
        <strong>The subscription payment is overdue.</strong> From {formatDay(until!)} the account becomes read-only.{" "}
        {pay || "Please tell the owner."}
      </Notice>
    ),
    isOwner && status === "trial" && (
      // The side menu says this too, but phones have no side menu.
      <Notice key="account" tone={daysLeft <= 3 ? "warn" : "info"} className={daysLeft <= 3 ? "" : "sm:hidden"}>
        Free trial: {daysLeft} {daysLeft === 1 ? "day" : "days"} left. {pay}
      </Notice>
    ),
    orderShare >= 0.8 && (
      <Notice key="orders" tone="warn">
        You have used {usage!.orders} of the {plan.maxOrders} orders in your {plan.name} plan this month.
        {orderShare >= 1 ? " Orders keep working, but please choose a bigger plan. " : " "}
        {pay}
      </Notice>
    ),
  ].filter(Boolean);
  return notices.length > 0 && <div className="mb-6 flex flex-col gap-2 print:hidden">{notices}</div>;
}
