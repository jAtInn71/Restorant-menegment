import { and, asc, count, desc, eq, gt, ilike, isNull, lte, max, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  announcements,
  auditLogs,
  leads,
  memberships,
  orders,
  plans,
  subscriptionInvoices,
  subscriptions,
  tenantDocuments,
  tenantFeatures,
  tenants,
  users,
} from "@/db/schema";
import { queueEmail } from "@/db/queries/emails";
import { getPlatformSettings, logPlatform } from "@/db/queries/platform";
import { platformToday, type Plan, type Subscription } from "@/db/queries/subscriptions";
import type { Tx } from "@/db/tx";
import { ACCOUNT_STATUS, type AccountStatus } from "@/lib/account";
import { addDays } from "@/lib/day";
import { AppError } from "@/lib/errors";
import { siteUrl } from "@/lib/mail";
import { fromPaise, toPaise } from "@/lib/money";
import type { DocumentKind, Module } from "@/lib/platform";

// What platform staff see and do. Never used by a restaurant's own screens,
// except for the few functions that take a tenantId from its checked context.

export const getCurrentAnnouncements = () =>
  db
    .select()
    .from(announcements)
    .where(and(lte(announcements.startsAt, sql`now()`), gt(announcements.endsAt, sql`now()`)))
    .orderBy(desc(announcements.startsAt));

/** The same rule as accountStatus(), for lists and counts. A test keeps the two equal. */
export function statusSql(today: string, graceDays: number): SQL<AccountStatus> {
  return sql<AccountStatus>`CASE
    WHEN ${tenants.closedAt} IS NOT NULL THEN 'closed'
    WHEN ${tenants.suspendedAt} IS NOT NULL THEN 'suspended'
    WHEN ${subscriptions.isFree} THEN 'active'
    WHEN ${subscriptions.paidUntil} IS NULL THEN CASE WHEN ${today}::date < ${subscriptions.trialEndsOn} THEN 'trial' ELSE 'read_only' END
    WHEN ${today}::date < ${subscriptions.paidUntil} THEN 'active'
    WHEN ${subscriptions.cancelledAt} IS NULL AND ${today}::date < ${subscriptions.paidUntil} + ${graceDays}::int THEN 'overdue'
    ELSE 'read_only' END`;
}

const lastOrder = db
  .select({ tenantId: orders.tenantId, at: max(orders.createdAt).as("last_at"), n: count().as("order_count") })
  .from(orders)
  .groupBy(orders.tenantId)
  .as("last_order");

export const PAGE_SIZE = 25;

export async function searchRestaurants(opts: { q?: string; status?: string; page: number }) {
  const status = statusSql(platformToday(), (await getPlatformSettings()).graceDays);
  // % and _ are wildcards in LIKE; a search for "50%" means the text itself.
  const like = opts.q ? `%${opts.q.replace(/[\\%_]/g, "\\$&")}%` : null;
  const filter = and(
    like ? or(ilike(tenants.name, like), ilike(tenants.slug, like), ilike(tenants.phone, like), ilike(subscriptions.billingEmail, like)) : undefined,
    opts.status === "to_check"
      ? and(eq(tenants.approval, "applied"), isNull(tenants.closedAt))
      : opts.status && opts.status in ACCOUNT_STATUS
        ? sql`${status} = ${opts.status}`
        : undefined,
  );
  const base = db
    .select({
      tenant: tenants,
      planName: plans.name,
      status,
      trialEndsOn: subscriptions.trialEndsOn,
      paidUntil: subscriptions.paidUntil,
      lastOrderAt: lastOrder.at,
    })
    .from(tenants)
    .innerJoin(subscriptions, eq(subscriptions.tenantId, tenants.id))
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .leftJoin(lastOrder, eq(lastOrder.tenantId, tenants.id))
    .where(filter)
    .orderBy(desc(tenants.createdAt), desc(tenants.id))
    .limit(PAGE_SIZE)
    .offset((opts.page - 1) * PAGE_SIZE);
  const total = db
    .select({ n: count() })
    .from(tenants)
    .innerJoin(subscriptions, eq(subscriptions.tenantId, tenants.id))
    .where(filter);
  const [rows, [{ n }]] = await Promise.all([base, total]);
  return { rows, total: n };
}

export async function getRestaurant(tenantId: string) {
  const [[orderInfo], team, [activity]] = await Promise.all([
    db.select({ n: count(), last: max(orders.createdAt) }).from(orders).where(eq(orders.tenantId, tenantId)),
    db
      .select({ id: users.id, name: users.name, email: users.email, phone: users.phone, role: memberships.role })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.tenantId, tenantId))
      .orderBy(asc(memberships.createdAt)),
    db.select({ last: max(auditLogs.createdAt) }).from(auditLogs).where(eq(auditLogs.tenantId, tenantId)),
  ]);
  const last = [orderInfo.last, activity.last].filter((d) => d !== null).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  return { orderCount: orderInfo.n, lastActivity: last, team };
}

// ============ Changes by platform staff ============

/** Locks the restaurant, applies the change and writes down who did what, all or nothing. */
async function changeRestaurant(
  userId: string,
  tenantId: string,
  action: string,
  work: (tx: Tx, tenant: typeof tenants.$inferSelect, sub: Subscription) => Promise<{ summary: string; before?: unknown; after?: unknown }>,
) {
  await db.transaction(async (tx) => {
    // Same order as billing: the subscription first.
    const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.tenantId, tenantId)).for("update");
    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, tenantId)).for("update");
    if (!tenant || !sub) throw new AppError("This restaurant was not found");
    await logPlatform(tx, { userId, tenantId, action, ...(await work(tx, tenant, sub)) });
  });
}

const setTenant = (tx: Tx, tenantId: string, data: Partial<typeof tenants.$inferInsert>) =>
  tx.update(tenants).set({ ...data, updatedAt: new Date() }).where(eq(tenants.id, tenantId));
const setSubscription = (tx: Tx, tenantId: string, data: Partial<typeof subscriptions.$inferInsert>) =>
  tx.update(subscriptions).set({ ...data, updatedAt: new Date() }).where(eq(subscriptions.tenantId, tenantId));

export const reviewRestaurant = (userId: string, tenantId: string, accept: boolean, note: string) =>
  changeRestaurant(userId, tenantId, accept ? "restaurant.approve" : "restaurant.reject", async (tx, tenant, sub) => {
    if (!accept && note.length < 3) throw new AppError("Give the reason. The restaurant will read it");
    await setTenant(tx, tenantId, {
      approval: accept ? "approved" : "rejected",
      approvalNote: note || null,
      // A refused restaurant stops at once; approving it later opens it again.
      ...(accept ? (tenant.approval === "rejected" ? { suspendedAt: null, suspendReason: null } : {}) : { suspendedAt: new Date(), suspendReason: note }),
    });
    if (sub.billingEmail) {
      await queueEmail(tx, {
        to: sub.billingEmail,
        subject: accept ? `${tenant.name} is approved` : `${tenant.name} was not approved`,
        body: accept ? `Your papers are checked and ${tenant.name} is approved.\n${note}` : `We could not approve ${tenant.name}. Reason: ${note}`,
      });
    }
    return { summary: `${accept ? "Approved" : "Refused"} ${tenant.name}${note ? `: ${note}` : ""}`, before: tenant.approval, after: accept ? "approved" : "rejected" };
  });

export const suspendRestaurant = (userId: string, tenantId: string, reason: string) =>
  changeRestaurant(userId, tenantId, "restaurant.suspend", async (tx, tenant) => {
    if (tenant.suspendedAt) throw new AppError("This restaurant is already suspended");
    await setTenant(tx, tenantId, { suspendedAt: new Date(), suspendReason: reason });
    return { summary: `Suspended ${tenant.name}: ${reason}` };
  });

export const reopenRestaurant = (userId: string, tenantId: string) =>
  changeRestaurant(userId, tenantId, "restaurant.reopen", async (tx, tenant) => {
    if (!tenant.suspendedAt && !tenant.closedAt) throw new AppError("This restaurant is already open");
    await setTenant(tx, tenantId, {
      suspendedAt: null,
      suspendReason: null,
      closedAt: null,
      ...(tenant.approval === "rejected" ? { approval: "applied" as const } : {}),
    });
    return { summary: `Opened ${tenant.name} again`, before: tenant.suspendReason };
  });

/** Hides it from everyone. Bills must be kept for years, so nothing is deleted. */
export const closeRestaurant = (userId: string, tenantId: string, reason: string) =>
  changeRestaurant(userId, tenantId, "restaurant.close", async (tx, tenant) => {
    if (tenant.closedAt) throw new AppError("This restaurant is already closed");
    await setTenant(tx, tenantId, { closedAt: new Date() });
    await tx
      .update(subscriptionInvoices)
      .set({ status: "void", updatedAt: new Date() })
      .where(and(eq(subscriptionInvoices.tenantId, tenantId), eq(subscriptionInvoices.status, "open")));
    await setSubscription(tx, tenantId, { cancelledAt: new Date(), autopayToken: null });
    return { summary: `Closed ${tenant.name}: ${reason}` };
  });

export const setTrialEnd = (userId: string, tenantId: string, day: string, reason: string) =>
  changeRestaurant(userId, tenantId, "subscription.trial", async (tx, tenant, sub) => {
    if (sub.isFree || sub.paidUntil) throw new AppError("This restaurant is not on a trial");
    if (day > addDays(platformToday(), 365)) throw new AppError("A trial can be at most one year from today");
    await setSubscription(tx, tenantId, { trialEndsOn: day });
    return { summary: `Trial of ${tenant.name} now ends on ${day}: ${reason}`, before: sub.trialEndsOn, after: day };
  });

export const setFree = (userId: string, tenantId: string, isFree: boolean) =>
  changeRestaurant(userId, tenantId, "subscription.free", async (tx, tenant) => {
    const { trialDays } = await getPlatformSettings(tx);
    await setSubscription(tx, tenantId, {
      isFree,
      // Ending a free account gives a fresh trial, so nobody is locked out the same minute.
      ...(isFree ? {} : { trialEndsOn: addDays(platformToday(), trialDays), paidUntil: null, cancelledAt: null }),
    });
    if (isFree) {
      await tx
        .update(subscriptionInvoices)
        .set({ status: "void", updatedAt: new Date() })
        .where(and(eq(subscriptionInvoices.tenantId, tenantId), eq(subscriptionInvoices.status, "open")));
    }
    return { summary: isFree ? `${tenant.name} is now free of charge` : `${tenant.name} is no longer free of charge` };
  });

/** Agrees a plan and price with one restaurant. It counts from its next invoice. */
export const agreePlan = (
  userId: string,
  tenantId: string,
  input: { planId: string; interval: Subscription["interval"]; price: number | null },
) =>
  changeRestaurant(userId, tenantId, "subscription.price", async (tx, tenant, sub) => {
    const [plan] = await tx.select().from(plans).where(eq(plans.id, input.planId));
    if (!plan) throw new AppError("This plan was not found");
    const [open] = await tx
      .select({ id: subscriptionInvoices.id })
      .from(subscriptionInvoices)
      .where(and(eq(subscriptionInvoices.tenantId, tenantId), eq(subscriptionInvoices.status, "open")));
    if (open) throw new AppError("Cancel the open invoice first, so that it is made again with the new price");
    const after = { planId: plan.id, interval: input.interval, customPrice: input.price === null ? null : fromPaise(toPaise(input.price)) };
    await setSubscription(tx, tenantId, { ...after, nextPlanId: null, nextInterval: null });
    return {
      summary: `${tenant.name}: ${plan.name}, ${input.interval}, ${after.customPrice ? `agreed price ₹${after.customPrice}` : "list price"}`,
      before: { planId: sub.planId, interval: sub.interval, customPrice: sub.customPrice },
      after,
    };
  });

export const cancelInvoice = (userId: string, tenantId: string, invoiceId: string) =>
  changeRestaurant(userId, tenantId, "invoice.cancel", async (tx, tenant) => {
    const [gone] = await tx
      .update(subscriptionInvoices)
      .set({ status: "void", updatedAt: new Date() })
      .where(and(eq(subscriptionInvoices.id, invoiceId), eq(subscriptionInvoices.tenantId, tenantId), eq(subscriptionInvoices.status, "open")))
      .returning();
    if (!gone) throw new AppError("This invoice is no longer open");
    return { summary: `Cancelled the unpaid invoice of ₹${gone.total} for ${tenant.name}` };
  });

/** `enabled` null follows the plan again. */
export const setModule = (userId: string, tenantId: string, module: Module, enabled: boolean | null) =>
  changeRestaurant(userId, tenantId, "restaurant.module", async (tx, tenant) => {
    await tx.delete(tenantFeatures).where(and(eq(tenantFeatures.tenantId, tenantId), eq(tenantFeatures.module, module)));
    if (enabled !== null) await tx.insert(tenantFeatures).values({ tenantId, module, enabled });
    return { summary: `${tenant.name}: ${module} ${enabled === null ? "as in the plan" : enabled ? "always on" : "always off"}` };
  });

// ============ Papers ============

export const getDocuments = (tenantId: string) =>
  db.select().from(tenantDocuments).where(eq(tenantDocuments.tenantId, tenantId)).orderBy(asc(tenantDocuments.kind));

export async function getDocument(documentId: string) {
  const [row] = await db.select().from(tenantDocuments).where(eq(tenantDocuments.id, documentId));
  return row ?? null;
}

/** A new paper replaces the old one of that kind and has to be checked again. Returns the file that is no longer needed. */
export async function saveDocument(
  tenantId: string,
  data: { kind: DocumentKind; number: string; expiresOn: string | null; fileKey: string; fileType: string },
) {
  return db.transaction(async (tx) => {
    const same = and(eq(tenantDocuments.tenantId, tenantId), eq(tenantDocuments.kind, data.kind));
    const [old] = await tx.delete(tenantDocuments).where(same).returning();
    await tx.insert(tenantDocuments).values({ ...data, tenantId });
    return old?.fileKey ?? null;
  });
}

export async function checkDocument(userId: string, documentId: string, accept: boolean, note: string) {
  if (!accept && note.length < 3) throw new AppError("Give the reason. The restaurant will read it");
  await db.transaction(async (tx) => {
    const [doc] = await tx
      .update(tenantDocuments)
      .set({ status: accept ? "accepted" : "refused", note: note || null, checkedBy: userId })
      .where(eq(tenantDocuments.id, documentId))
      .returning();
    if (!doc) throw new AppError("This paper was replaced. Load the page again");
    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, doc.tenantId));
    await logPlatform(tx, {
      userId,
      tenantId: doc.tenantId,
      action: "document.check",
      summary: `${accept ? "Accepted" : "Refused"} the ${doc.kind.toUpperCase()} paper of ${tenant.name}${note ? `: ${note}` : ""}`,
    });
    const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.tenantId, doc.tenantId));
    if (!accept && sub.billingEmail) {
      await queueEmail(tx, {
        to: sub.billingEmail,
        subject: `${tenant.name}: please send your ${doc.kind.toUpperCase()} paper again`,
        body: `We could not accept it. Reason: ${note}\n\nUpload it here: ${siteUrl(`/${tenant.slug}/owner/subscription`)}`,
      });
    }
  });
}

// ============ Numbers for the dashboard ============

/** What paying restaurants bring in per month, a yearly price counted as a twelfth. */
export async function getPlatformNumbers() {
  const today = platformToday();
  const { graceDays } = await getPlatformSettings();
  const status = statusSql(today, graceDays);
  const rows = await db
    .select({ tenant: tenants, sub: subscriptions, plan: plans, status, lastOrderAt: lastOrder.at })
    .from(tenants)
    .innerJoin(subscriptions, eq(subscriptions.tenantId, tenants.id))
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .leftJoin(lastOrder, eq(lastOrder.tenantId, tenants.id));
  const monthStart = sql`date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`;
  const [[income], [overdue], newLeads] = await Promise.all([
    db
      .select({ total: sql<string>`coalesce(sum(${subscriptionInvoices.taxable}), 0)` })
      .from(subscriptionInvoices)
      .where(and(eq(subscriptionInvoices.status, "paid"), sql`${subscriptionInvoices.paidAt} >= ${monthStart}`)),
    db
      .select({ n: count(), total: sql<string>`coalesce(sum(${subscriptionInvoices.total}), 0)` })
      .from(subscriptionInvoices)
      .where(and(eq(subscriptionInvoices.status, "open"), eq(subscriptionInvoices.kind, "renewal"), sql`${subscriptionInvoices.dueOn} <= ${today}`)),
    db.$count(leads, eq(leads.status, "new")),
  ]);
  const monthly = (sub: Subscription, plan: Plan) => {
    const price = sub.customPrice ?? (sub.interval === "yearly" ? plan.yearlyPrice : plan.monthlyPrice);
    return Math.round(toPaise(price ?? 0) / (sub.interval === "yearly" ? 12 : 1));
  };
  const paying = rows.filter((r) => !r.sub.isFree && r.sub.paidUntil && (r.status === "active" || r.status === "overdue"));
  const trialsOver = rows.filter((r) => !r.sub.isFree && r.sub.trialEndsOn <= today);
  const everPaid = rows.filter((r) => r.sub.paidUntil !== null);
  const monthAgo = addDays(today, -30);
  const weekAgo = new Date(Date.now() - 7 * 86_400_000);
  return {
    rows,
    active: rows.filter((r) => ["trial", "active", "overdue"].includes(r.status)).length,
    newThisMonth: rows.filter((r) => platformToday(r.tenant.createdAt) >= `${today.slice(0, 7)}-01`).length,
    trialsEnding: rows.filter((r) => r.status === "trial" && r.sub.trialEndsOn <= addDays(today, 7)),
    overdue: rows.filter((r) => r.status === "overdue"),
    overdueTotal: overdue.total,
    incomeThisMonth: income.total,
    monthlyIncome: fromPaise(paying.reduce((sum, r) => sum + monthly(r.sub, r.plan), 0)),
    paying: paying.length,
    /** Of everyone whose trial is over, how many bought. */
    trialToPaid: trialsOver.length ? trialsOver.filter((r) => r.sub.paidUntil !== null).length / trialsOver.length : null,
    /** Left in the last 30 days, out of everyone who was paying then. */
    cancelRate: (() => {
      const left = everPaid.filter((r) => !paying.includes(r) && r.sub.paidUntil! >= monthAgo && r.sub.paidUntil! <= today).length;
      return paying.length + left > 0 ? left / (paying.length + left) : null;
    })(),
    /** They pay or try, but have not taken an order for a week. */
    atRisk: rows.filter(
      (r) => ["trial", "active", "overdue"].includes(r.status) && r.tenant.createdAt < weekAgo && (!r.lastOrderAt || r.lastOrderAt < weekAgo),
    ),
    newLeads,
  };
}
