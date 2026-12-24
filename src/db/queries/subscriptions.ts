import { and, asc, count, desc, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  invitations,
  memberships,
  orders,
  outlets,
  plans,
  subscriptionInvoices,
  subscriptions,
  tenantFeatures,
  tenants,
  type InvoiceParty,
} from "@/db/schema";
import { queueEmail } from "@/db/queries/emails";
import { getPlatformSettings, logPlatform, nextPlatformNumber, type PlatformSettings } from "@/db/queries/platform";
import { businessDate, financialYear, type Tx } from "@/db/tx";
import {
  accountStatus,
  invoiceAmounts,
  isUpgrade,
  PLATFORM_TIME_ZONE,
  planPrice,
  RENEWAL_LEAD_DAYS,
  unusedCredit,
  type Interval,
} from "@/lib/account";
import { addDays, addMonths } from "@/lib/day";
import { AppError } from "@/lib/errors";
import { formatCurrency, formatDay } from "@/lib/format";
import { siteUrl } from "@/lib/mail";
import { toPaise } from "@/lib/money";
import { STAFF_ROLES } from "@/lib/permissions";
import { MODULES } from "@/lib/platform";

export type Plan = typeof plans.$inferSelect;
export type Subscription = typeof subscriptions.$inferSelect;
export type SubscriptionInvoice = typeof subscriptionInvoices.$inferSelect;
type Db = Tx | typeof db;

export const platformToday = (now = new Date()) => businessDate(PLATFORM_TIME_ZONE, now);

export const getPlans = (onlyPublic = false) =>
  db.select().from(plans).where(onlyPublic ? eq(plans.isPublic, true) : undefined).orderBy(asc(plans.rank));

async function getPlan(tx: Db, planId: string) {
  const [plan] = await tx.select().from(plans).where(eq(plans.id, planId));
  if (!plan) throw new AppError("This plan was not found");
  return plan;
}

/** What this restaurant has bought and may do right now. */
export async function getAccount(tenantId: string, tx: Db = db, now = new Date()) {
  // One after the other: inside a transaction there is only one connection.
  const [row] = await tx
    .select({ tenant: tenants, sub: subscriptions, plan: plans })
    .from(tenants)
    .innerJoin(subscriptions, eq(subscriptions.tenantId, tenants.id))
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .where(eq(tenants.id, tenantId));
  const features = await tx.select().from(tenantFeatures).where(eq(tenantFeatures.tenantId, tenantId));
  const settings = await getPlatformSettings(tx);
  if (!row) throw new Error("This restaurant has no subscription");
  const today = platformToday(now);
  const { status, until } = accountStatus(row.tenant, row.sub, today, settings.graceDays);
  const modules = MODULES.filter((m) => features.find((f) => f.module === m)?.enabled ?? row.plan.modules.includes(m));
  return { ...row, settings, today, status, until, modules, canChange: ["trial", "active", "overdue"].includes(status) };
}
export type Account = Awaited<ReturnType<typeof getAccount>>;

export async function startTrial(tx: Tx, tenantId: string, planId: string, billing: { name: string; email: string; state: string }) {
  const [plan, settings] = [await getPlan(tx, planId), await getPlatformSettings(tx)];
  if (!plan.isPublic) throw new AppError("This plan is not offered any more");
  await tx.insert(subscriptions).values({
    tenantId,
    planId,
    trialEndsOn: addDays(platformToday(), settings.trialDays),
    billingName: billing.name,
    billingEmail: billing.email,
    billingState: billing.state,
  });
}

// ============ Limits ============

const staffRoles = inArray(memberships.role, [...STAFF_ROLES]);

export async function getUsage(tenantId: string, tx: Db = db) {
  const monthStart = `${platformToday().slice(0, 7)}-01`;
  const [outlet] = await tx
    .select({ n: count() })
    .from(outlets)
    .where(and(eq(outlets.tenantId, tenantId), eq(outlets.isActive, true)));
  const [staff] = await tx.select({ n: count() }).from(memberships).where(and(eq(memberships.tenantId, tenantId), staffRoles));
  const [invited] = await tx
    .select({ n: count() })
    .from(invitations)
    .where(and(eq(invitations.tenantId, tenantId), isNull(invitations.acceptedAt), gt(invitations.expiresAt, sql`now()`)));
  const [order] = await tx
    .select({ n: count() })
    .from(orders)
    .where(and(eq(orders.tenantId, tenantId), sql`${orders.createdAt} >= ${monthStart}::timestamp AT TIME ZONE ${PLATFORM_TIME_ZONE}`));
  return { outlets: outlet.n, staff: staff.n, invited: invited.n, orders: order.n };
}

/**
 * Called before one more outlet or colleague is added. The restaurant's row is
 * locked, so two additions at the same moment cannot both take the last place.
 */
export async function requireRoom(tx: Tx, tenantId: string, what: "outlets" | "staff", opts: { countInvited?: boolean } = {}) {
  await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, tenantId)).for("update");
  const [{ plan }, usage] = [await getAccount(tenantId, tx), await getUsage(tenantId, tx)];
  const limit = what === "outlets" ? plan.maxOutlets : plan.maxStaff;
  const used = what === "outlets" ? usage.outlets : usage.staff + (opts.countInvited ? usage.invited : 0);
  if (limit !== null && used >= limit) {
    const thing = what === "outlets" ? `${limit} open outlet${limit === 1 ? "" : "s"}` : `${limit} people on the team`;
    throw new AppError(`Your ${plan.name} plan allows ${thing}. Choose a bigger plan under Subscription to add more`);
  }
}

async function requireFits(tx: Tx, tenantId: string, plan: Plan) {
  const usage = await getUsage(tenantId, tx);
  if (plan.maxOutlets !== null && usage.outlets > plan.maxOutlets) {
    throw new AppError(`${plan.name} allows ${plan.maxOutlets} outlets and you have ${usage.outlets} open. Close some first`);
  }
  if (plan.maxStaff !== null && usage.staff > plan.maxStaff) {
    throw new AppError(`${plan.name} allows ${plan.maxStaff} people and your team has ${usage.staff}. Remove some first`);
  }
}

// ============ Invoices ============

/** Everything that changes a subscription goes through this lock first, then touches its invoices. */
async function lockSubscription(tx: Tx, tenantId: string) {
  const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.tenantId, tenantId)).for("update");
  if (!sub) throw new AppError("This restaurant was not found");
  return sub;
}

const isOpen = eq(subscriptionInvoices.status, "open");
const voidOpen = (tx: Tx, tenantId: string) =>
  tx
    .update(subscriptionInvoices)
    .set({ status: "void", updatedAt: new Date() })
    .where(and(eq(subscriptionInvoices.tenantId, tenantId), isOpen));

const sellerOf = (s: PlatformSettings): InvoiceParty => ({
  name: s.legalName ?? s.productName,
  address: s.address,
  gstin: s.gstin,
  stateCode: s.stateCode,
  email: s.supportEmail,
});

async function createInvoice(
  tx: Tx,
  sub: Subscription,
  input: { plan: Plan; interval: Interval; kind: SubscriptionInvoice["kind"]; creditPaise?: number; dueOn: string },
) {
  if (!sub.billingName || !sub.billingState || !sub.billingEmail || !sub.billingAddress) {
    throw new AppError("Fill in your billing details first. They are printed on the invoice");
  }
  const { plan, interval } = input;
  const agreed = plan.id === sub.planId && interval === sub.interval ? sub.customPrice : null;
  const price = agreed ?? planPrice(plan, interval);
  if (price === null) throw new AppError(`The price of ${plan.name} is agreed together. Please contact us`);
  const settings = await getPlatformSettings(tx);
  const gst = settings.gstin ? { rate: Number(settings.gstRate), sameState: settings.stateCode === sub.billingState } : null;
  await voidOpen(tx, sub.tenantId);
  const [invoice] = await tx
    .insert(subscriptionInvoices)
    .values({
      tenantId: sub.tenantId,
      planId: plan.id,
      planName: plan.name,
      kind: input.kind,
      interval,
      ...invoiceAmounts(toPaise(price), input.creditPaise ?? 0, gst),
      gstRate: gst ? settings.gstRate : "0",
      sacCode: settings.sacCode,
      seller: sellerOf(settings),
      buyer: {
        name: sub.billingName,
        address: sub.billingAddress,
        gstin: sub.billingGstin,
        stateCode: sub.billingState,
        email: sub.billingEmail,
      },
      dueOn: input.dueOn,
    })
    .returning();
  return invoice;
}

/**
 * Money already paid for days that are still ahead. Upgrading uses up everything
 * paid before it, so only payments from the last upgrade onwards still count.
 */
async function creditLeft(tx: Tx, tenantId: string, today: string) {
  const paid = await tx
    .select()
    .from(subscriptionInvoices)
    .where(and(eq(subscriptionInvoices.tenantId, tenantId), eq(subscriptionInvoices.status, "paid")))
    .orderBy(asc(subscriptionInvoices.paidAt));
  return paid
    .slice(Math.max(paid.findLastIndex((i) => i.kind === "upgrade"), 0))
    .reduce((sum, i) => sum + unusedCredit({ price: i.price, periodStart: i.periodStart!, periodEnd: i.periodEnd! }, today), 0);
}

/** Buys, upgrades or books a smaller plan. Gives back the invoice to pay, or the day the change happens. */
export async function choosePlan(tenantId: string, planId: string, interval: Interval, now = new Date()) {
  return db.transaction(async (tx) => {
    const sub = await lockSubscription(tx, tenantId);
    if (sub.isFree) throw new AppError("This account is free of charge. There is nothing to pay");
    const [plan, current] = [await getPlan(tx, planId), await getPlan(tx, sub.planId)];
    if (!plan.isPublic && plan.id !== sub.planId) throw new AppError("This plan is not offered any more");
    await requireFits(tx, tenantId, plan);
    const { status, today } = await getAccount(tenantId, tx, now);
    if (status === "suspended" || status === "closed") throw new AppError("This restaurant is switched off. Please contact us");

    const same = plan.id === sub.planId && interval === sub.interval;
    if (status === "active") {
      const undoes = sub.cancelledAt || sub.nextPlanId;
      if (same && !undoes) throw new AppError("You already have this plan");
      const credit = await creditLeft(tx, tenantId, today);
      const price = planPrice(plan, interval);
      const startsNow =
        isUpgrade({ rank: current.rank, interval: sub.interval }, { rank: plan.rank, interval }) &&
        (price === null || toPaise(price) > credit);
      if (startsNow) {
        return { invoice: await createInvoice(tx, sub, { plan, interval, kind: "upgrade", creditPaise: credit, dueOn: today }) };
      }
      if (price === null && !same) throw new AppError(`The price of ${plan.name} is agreed together. Please contact us`);
      await voidOpen(tx, tenantId);
      await tx
        .update(subscriptions)
        .set({ nextPlanId: same ? null : plan.id, nextInterval: same ? null : interval, cancelledAt: null, updatedAt: now })
        .where(eq(subscriptions.tenantId, tenantId));
      return { startsOn: sub.paidUntil! };
    }
    const kind = status === "overdue" ? "renewal" : "first";
    return { invoice: await createInvoice(tx, sub, { plan, interval, kind, dueOn: status === "overdue" ? sub.paidUntil! : today }) };
  });
}

/** The plan goes on; the next invoice waits to be paid by hand. */
export async function stopAutopay(tenantId: string) {
  await db.transaction(async (tx) => {
    await lockSubscription(tx, tenantId);
    await tx.update(subscriptions).set({ autopayToken: null, updatedAt: new Date() }).where(eq(subscriptions.tenantId, tenantId));
  });
}

export async function cancelSubscription(tenantId: string, now = new Date()) {
  await db.transaction(async (tx) => {
    const sub = await lockSubscription(tx, tenantId);
    if (sub.isFree || !sub.paidUntil) throw new AppError("There is no paid plan to cancel");
    if (sub.cancelledAt) throw new AppError("This plan is already cancelled");
    await voidOpen(tx, tenantId);
    await tx
      .update(subscriptions)
      .set({ cancelledAt: now, nextPlanId: null, nextInterval: null, autopayToken: null, updatedAt: now })
      .where(eq(subscriptions.tenantId, tenantId));
  });
}

export async function saveBillingDetails(
  tenantId: string,
  data: Pick<Subscription, "billingName" | "billingEmail" | "billingAddress" | "billingGstin" | "billingState">,
) {
  await db.transaction(async (tx) => {
    const sub = await lockSubscription(tx, tenantId);
    const [updated] = await tx
      .update(subscriptions)
      .set({ ...data, billingGstin: data.billingGstin || null, updatedAt: new Date() })
      .where(eq(subscriptions.tenantId, tenantId))
      .returning();
    // An unpaid invoice shows the old details and perhaps the wrong tax, so it is made again.
    const [open] = await tx.select().from(subscriptionInvoices).where(and(eq(subscriptionInvoices.tenantId, sub.tenantId), isOpen));
    if (open) {
      await createInvoice(tx, updated, {
        plan: await getPlan(tx, open.planId),
        interval: open.interval,
        kind: open.kind,
        creditPaise: toPaise(open.credit),
        dueOn: open.dueOn,
      });
    }
  });
}

export type Payment = {
  method: NonNullable<SubscriptionInvoice["method"]>;
  reference: string;
  /** Id at the payment company. The same payment reported twice counts once. */
  providerPaymentId?: string;
  recordedBy?: string;
  autopay?: { customer: string; token: string };
};

export async function payInvoice(invoiceId: string, payment: Payment, now = new Date()) {
  return db.transaction(async (tx) => {
    const [found] = await tx
      .select({ tenantId: subscriptionInvoices.tenantId })
      .from(subscriptionInvoices)
      .where(eq(subscriptionInvoices.id, invoiceId));
    if (!found) throw new AppError("This invoice was not found");
    const sub = await lockSubscription(tx, found.tenantId);
    const [invoice] = await tx.select().from(subscriptionInvoices).where(eq(subscriptionInvoices.id, invoiceId)).for("update");
    if (payment.providerPaymentId && invoice.providerPaymentId === payment.providerPaymentId) return invoice;
    if (invoice.status !== "open") {
      throw new AppError(`This invoice is already ${invoice.status === "void" ? "cancelled" : invoice.status}`);
    }

    const today = platformToday(now);
    const settings = await getPlatformSettings(tx);
    const covered = sub.paidUntil ?? sub.trialEndsOn;
    // Paying a few days late still starts where the old period ended: those days
    // were used. After the account was read-only, or in an upgrade, it starts today.
    const continues =
      invoice.kind !== "upgrade" && !sub.isFree && (sub.paidUntil ? today < addDays(covered, settings.graceDays) : today < covered);
    const start = continues ? covered : today;
    const anchor = continues && sub.paidUntil && sub.anchorDay ? sub.anchorDay : Number(start.slice(8));
    const end = addMonths(start, invoice.interval === "yearly" ? 12 : 1, anchor);
    const samePlan = invoice.planId === sub.planId && invoice.interval === sub.interval;
    await tx
      .update(subscriptions)
      .set({
        planId: invoice.planId,
        interval: invoice.interval,
        paidUntil: end,
        anchorDay: anchor,
        isFree: false,
        cancelledAt: null,
        nextPlanId: null,
        nextInterval: null,
        customPrice: samePlan ? sub.customPrice : null,
        ...(payment.autopay ? { autopayCustomer: payment.autopay.customer, autopayToken: payment.autopay.token } : {}),
        updatedAt: now,
      })
      .where(eq(subscriptions.tenantId, sub.tenantId));

    const year = financialYear(today);
    const running = await nextPlatformNumber(tx, "invoice", year);
    const [paid] = await tx
      .update(subscriptionInvoices)
      .set({
        status: "paid",
        number: `${settings.invoicePrefix}/${year}/${String(running).padStart(5, "0")}`,
        paidAt: now,
        periodStart: start,
        periodEnd: end,
        method: payment.method,
        reference: payment.reference,
        recordedBy: payment.recordedBy,
        providerPaymentId: payment.providerPaymentId,
        lastError: null,
        updatedAt: now,
      })
      .where(eq(subscriptionInvoices.id, invoiceId))
      .returning();
    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, sub.tenantId));
    await logPlatform(tx, {
      userId: payment.recordedBy ?? null,
      tenantId: tenant.id,
      action: "invoice.paid",
      summary: `Invoice ${paid.number}: ${formatCurrency(paid.total)} by ${payment.method} (${payment.reference})`,
    });
    await queueEmail(tx, {
      to: paid.buyer.email!,
      onceKey: `paid:${paid.id}`,
      subject: `Payment received: invoice ${paid.number}`,
      body: `Thank you. We received ${formatCurrency(paid.total)} for ${tenant.name}.\n\nPlan: ${paid.planName}, paid until ${formatDay(addDays(end, -1))} ${addDays(end, -1).slice(0, 4)}.\nYour invoice: ${siteUrl(`/${tenant.slug}/owner/subscription/invoices/${paid.id}`)}`,
    });
    return paid;
  });
}

/** Records a refund that was already sent back. The days it paid for end with it. */
export async function markRefunded(invoiceId: string, reason: string, userId: string, now = new Date()) {
  await db.transaction(async (tx) => {
    const [found] = await tx
      .select({ tenantId: subscriptionInvoices.tenantId })
      .from(subscriptionInvoices)
      .where(eq(subscriptionInvoices.id, invoiceId));
    if (!found) throw new AppError("This invoice was not found");
    const sub = await lockSubscription(tx, found.tenantId);
    const [invoice] = await tx.select().from(subscriptionInvoices).where(eq(subscriptionInvoices.id, invoiceId)).for("update");
    if (invoice.status !== "paid") throw new AppError("Only a paid invoice can be refunded");
    const settings = await getPlatformSettings(tx);
    const year = financialYear(platformToday(now));
    const running = await nextPlatformNumber(tx, "credit", year);
    const creditNoteNumber = `${settings.invoicePrefix}C/${year}/${String(running).padStart(4, "0")}`;
    await tx
      .update(subscriptionInvoices)
      .set({ status: "refunded", refundedAt: now, refundReason: reason, creditNoteNumber, updatedAt: now })
      .where(eq(subscriptionInvoices.id, invoiceId));
    if (invoice.periodEnd === sub.paidUntil) {
      await voidOpen(tx, sub.tenantId);
      await tx
        .update(subscriptions)
        .set({ paidUntil: invoice.periodStart, cancelledAt: now, autopayToken: null, nextPlanId: null, nextInterval: null, updatedAt: now })
        .where(eq(subscriptions.tenantId, sub.tenantId));
    }
    await logPlatform(tx, {
      userId,
      tenantId: sub.tenantId,
      action: "invoice.refunded",
      summary: `Refunded invoice ${invoice.number} (${formatCurrency(invoice.total)}), credit note ${creditNoteNumber}: ${reason}`,
    });
    await queueEmail(tx, {
      to: invoice.buyer.email!,
      onceKey: `refund:${invoice.id}`,
      subject: `Refund for invoice ${invoice.number}`,
      body: `We refunded ${formatCurrency(invoice.total)}. Credit note: ${creditNoteNumber}.\nReason: ${reason}`,
    });
  });
}

export async function getInvoice(invoiceId: string, tenantId?: string) {
  const [invoice] = await db
    .select()
    .from(subscriptionInvoices)
    .where(and(eq(subscriptionInvoices.id, invoiceId), tenantId ? eq(subscriptionInvoices.tenantId, tenantId) : undefined));
  return invoice ?? null;
}

export const getInvoicesForTenant = (tenantId: string) =>
  db
    .select()
    .from(subscriptionInvoices)
    .where(eq(subscriptionInvoices.tenantId, tenantId))
    .orderBy(desc(subscriptionInvoices.createdAt));

export async function getOpenInvoice(tenantId: string) {
  const [invoice] = await db.select().from(subscriptionInvoices).where(and(eq(subscriptionInvoices.tenantId, tenantId), isOpen));
  return invoice ?? null;
}

// ============ The clock ============

/** Makes the next invoice when the paid days are nearly over. Safe to run any number of times. */
export async function renewIfDue(tenantId: string, now = new Date()) {
  return db.transaction(async (tx) => {
    const sub = await lockSubscription(tx, tenantId);
    const account = await getAccount(tenantId, tx, now);
    const { today, status, tenant } = account;
    if (!sub.paidUntil || sub.isFree || sub.cancelledAt || !["active", "overdue", "read_only"].includes(status)) return null;
    // After two months without payment we stop asking; they can still buy again.
    if (today < addDays(sub.paidUntil, -RENEWAL_LEAD_DAYS) || today > addDays(sub.paidUntil, 60)) return null;
    const [open] = await tx.select().from(subscriptionInvoices).where(and(eq(subscriptionInvoices.tenantId, tenantId), isOpen));
    if (open) return null;
    const invoice = await createInvoice(tx, sub, {
      plan: await getPlan(tx, sub.nextPlanId ?? sub.planId),
      interval: sub.nextInterval ?? sub.interval,
      kind: "renewal",
      dueOn: sub.paidUntil,
    });
    await queueEmail(tx, {
      to: sub.billingEmail!,
      onceKey: `renewal:${tenantId}:${sub.paidUntil}`,
      subject: `${tenant.name}: ${formatCurrency(invoice.total)} due on ${formatDay(invoice.dueOn)}`,
      body: `Your ${invoice.planName} plan for ${tenant.name} is paid until ${formatDay(addDays(invoice.dueOn, -1))}.\n\n${
        sub.autopayToken ? "We will collect the next payment automatically. You do not need to do anything." : "Please pay here to continue:"
      }\n${siteUrl(`/${tenant.slug}/owner/subscription`)}`,
    });
    return invoice;
  });
}

/** Trial ending, payment late, account now read-only. Each goes out once. */
export async function remind(tenantId: string, now = new Date()) {
  const { tenant, sub, settings, status, today } = await getAccount(tenantId, db, now);
  if (sub.isFree || sub.cancelledAt || !sub.billingEmail) return;
  const link = siteUrl(`/${tenant.slug}/owner/subscription`);
  const send = (key: string, subject: string, text: string) =>
    queueEmail(db, { to: sub.billingEmail!, onceKey: `${key}:${tenantId}:${sub.paidUntil ?? sub.trialEndsOn}`, subject, body: `${text}\n\n${link}` });

  if (status === "trial" && today >= addDays(sub.trialEndsOn, -3)) {
    await send("trial-ending", `${tenant.name}: your free trial ends on ${formatDay(sub.trialEndsOn)}`, "Choose a plan to keep taking orders after the trial. The free days that are left are not lost.");
  } else if (status === "overdue") {
    await send("overdue", `${tenant.name}: payment is overdue`, `Please pay before ${formatDay(addDays(sub.paidUntil!, settings.graceDays))}. After that the account becomes read-only: you can see everything but take no new orders.`);
  } else if (status === "read_only" && today <= addDays(sub.paidUntil ?? sub.trialEndsOn, settings.graceDays + 30)) {
    await send("read-only", `${tenant.name} is now read-only`, "Nothing is deleted. You can see everything and finish open orders, but new orders and changes need a paid plan.");
  }
}

/** Offers to buy that nobody paid. Renewals stay, because those days are owed. */
export const voidStaleInvoices = (now = new Date()) =>
  db
    .update(subscriptionInvoices)
    .set({ status: "void", updatedAt: now })
    .where(
      and(
        isOpen,
        inArray(subscriptionInvoices.kind, ["first", "upgrade"]),
        lt(subscriptionInvoices.createdAt, new Date(now.getTime() - 7 * 86_400_000)),
      ),
    );
