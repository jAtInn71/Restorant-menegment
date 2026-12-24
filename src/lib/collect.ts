import { and, eq, gt, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { subscriptionInvoices, subscriptions, tenants, webhookEvents } from "@/db/schema";
import { queueEmail } from "@/db/queries/emails";
import { getInvoice, payInvoice, platformToday, remind, renewIfDue, voidStaleInvoices, type SubscriptionInvoice } from "@/db/queries/subscriptions";
import { AppError } from "@/lib/errors";
import { formatCurrency } from "@/lib/format";
import { siteUrl } from "@/lib/mail";
import { toPaise } from "@/lib/money";
import {
  announceCharge,
  AUTOPAY_NOTICE_HOURS,
  chargeAnnounced,
  createCustomer,
  createPaymentOrder,
  fetchPayment,
  findOrderPayment,
  paymentErrorText,
  paymentMode,
  wasRefused,
} from "@/lib/payments";

// Moves money for our own invoices: pay now, pay automatically, and hearing
// back from the payment company.

const MAX_TRIES = 3;
const hoursFrom = (now: Date, hours: number) => new Date(now.getTime() + hours * 3_600_000);
const billOf = (i: SubscriptionInvoice) => ({ id: i.id, tenantId: i.tenantId, paise: toPaise(i.total) });

/** What the payment window needs. The same unpaid order is used again, so two tabs do not become two payments. */
export async function startPayment(invoice: SubscriptionInvoice, opts: { autopay: boolean; contact: string }) {
  if (invoice.status !== "open") throw new AppError("This invoice is no longer open. Load the page again");
  try {
    let customer: string | undefined;
    if (opts.autopay) {
      const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.tenantId, invoice.tenantId));
      customer =
        sub.autopayCustomer ??
        (await createCustomer({ name: invoice.buyer.name.slice(0, 50), email: invoice.buyer.email!, contact: opts.contact }));
      await db.update(subscriptions).set({ autopayCustomer: customer }).where(eq(subscriptions.tenantId, invoice.tenantId));
    }
    const reusable = invoice.providerOrderId && !invoice.chargeAfter && !opts.autopay;
    // Permission covers price rises and an upgrade up to double today's amount.
    const orderId = reusable
      ? invoice.providerOrderId!
      : await createPaymentOrder(billOf(invoice), customer ? { customer, maxPaise: toPaise(invoice.total) * 2 } : undefined);
    if (!reusable) {
      await db
        .update(subscriptionInvoices)
        .set({ providerOrderId: orderId, chargeAfter: null, updatedAt: new Date() })
        .where(eq(subscriptionInvoices.id, invoice.id));
    }
    return { orderId, customer, keyId: process.env.RAZORPAY_KEY_ID!, paise: toPaise(invoice.total) };
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error("Razorpay order failed:", paymentErrorText(err));
    throw new AppError("The payment company did not answer. Please try again in a minute");
  }
}

/** Looks the payment up at Razorpay and, if it is one of ours and complete, marks the invoice paid. */
export async function settlePayment(paymentId: string) {
  const payment = await fetchPayment(paymentId);
  // Other payments on the same Razorpay account are not ours to judge.
  if (!payment.invoiceId) return null;
  if (payment.status !== "captured") return null;
  const invoice = await getInvoice(payment.invoiceId);
  if (!invoice) throw new AppError(`Payment ${paymentId} names an invoice that does not exist`);
  if (payment.currency !== "INR" || payment.paise !== toPaise(invoice.total)) {
    throw new AppError(`Payment ${paymentId} is not the amount of its invoice`);
  }
  if (invoice.status !== "open" && invoice.providerPaymentId !== payment.id) {
    // Paid twice, or paid after it was replaced. Someone has to give this money back.
    throw new AppError(`Payment ${paymentId} arrived for an invoice that is already ${invoice.status}. Refund it in Razorpay`);
  }
  return payInvoice(invoice.id, {
    method: "razorpay",
    reference: payment.id,
    providerPaymentId: payment.id,
    autopay: payment.autopay,
  });
}

async function chargeFailed(invoice: SubscriptionInvoice, reason: string, now: Date) {
  // Clearing the order lets the next run start over with a new notice to the bank.
  await db
    .update(subscriptionInvoices)
    .set({ providerOrderId: null, chargeAfter: hoursFrom(now, 1), lastError: reason, updatedAt: now })
    .where(and(eq(subscriptionInvoices.id, invoice.id), eq(subscriptionInvoices.status, "open")));
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, invoice.tenantId));
  await queueEmail(db, {
    to: invoice.buyer.email!,
    onceKey: `charge-failed:${invoice.id}:${invoice.attempts}`,
    subject: `${tenant.name}: the automatic payment did not work`,
    body: `We could not collect ${formatCurrency(invoice.total)} (${reason}).\nPlease pay here: ${siteUrl(`/${tenant.slug}/owner/subscription`)}`,
  });
}

/** One step of an automatic payment: announce it, or charge what was announced. */
async function collectAutomatically(invoiceId: string, now: Date) {
  const open = await getInvoice(invoiceId);
  if (!open) return;
  // Not before the day it is due, and never without the notice banks require.
  const dueAt = new Date(`${open.dueOn}T10:00:00+05:30`);
  const next = open.providerOrderId ? hoursFrom(now, 24) : new Date(Math.max(hoursFrom(now, AUTOPAY_NOTICE_HOURS).getTime(), dueAt.getTime()));
  // Taking the turn first means a second server, or a crash halfway, cannot charge twice.
  const [invoice] = await db
    .update(subscriptionInvoices)
    .set({
      chargeAfter: next,
      attempts: sql`${subscriptionInvoices.attempts} + CASE WHEN ${subscriptionInvoices.providerOrderId} IS NULL THEN 0 ELSE 1 END`,
    })
    .where(
      and(
        eq(subscriptionInvoices.id, invoiceId),
        eq(subscriptionInvoices.status, "open"),
        lt(subscriptionInvoices.attempts, MAX_TRIES),
        or(isNull(subscriptionInvoices.chargeAfter), lte(subscriptionInvoices.chargeAfter, now)),
      ),
    )
    .returning();
  if (!invoice) return;
  const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.tenantId, invoice.tenantId));
  if (!sub.autopayToken || !sub.autopayCustomer) return;

  if (paymentMode() === "test") {
    if (platformToday(now) >= invoice.dueOn) await payInvoice(invoice.id, { method: "test", reference: "automatic test payment" }, now);
    else await db.update(subscriptionInvoices).set({ chargeAfter: null }).where(eq(subscriptionInvoices.id, invoice.id));
    return;
  }
  if (!invoice.providerOrderId) {
    let orderId: string;
    try {
      orderId = await announceCharge(billOf(invoice), sub.autopayToken, next);
    } catch (err) {
      await db.update(subscriptionInvoices).set({ chargeAfter: hoursFrom(now, 1) }).where(eq(subscriptionInvoices.id, invoice.id));
      throw err;
    }
    await db.update(subscriptionInvoices).set({ providerOrderId: orderId, updatedAt: now }).where(eq(subscriptionInvoices.id, invoice.id));
    return;
  }
  // An earlier try whose answer was lost may have worked after all.
  const earlier = await findOrderPayment(invoice.providerOrderId);
  if (earlier.paymentId) return void (await settlePayment(earlier.paymentId));
  if (earlier.undecided) return;
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, invoice.tenantId));
  try {
    await chargeAnnounced(billOf(invoice), {
      orderId: invoice.providerOrderId,
      customer: sub.autopayCustomer,
      token: sub.autopayToken,
      email: invoice.buyer.email!,
      contact: tenant.phone ?? "",
      description: `${invoice.planName} plan`,
    });
  } catch (err) {
    // Without a clear "no" the money may have moved, so wait and look again instead of charging anew.
    if (!wasRefused(err)) throw err;
    await chargeFailed(invoice, paymentErrorText(err), now);
  }
}

/** Handles each message from Razorpay once. Problems stay visible under System health. */
export async function handleWebhook(
  eventId: string,
  event: { event: string; payload?: { payment?: { entity?: { id?: string; order_id?: string; error_description?: string } } } },
) {
  await db.insert(webhookEvents).values({ eventId, type: event.event }).onConflictDoNothing();
  const [known] = await db.select().from(webhookEvents).where(eq(webhookEvents.eventId, eventId));
  if (known.handledAt) return;
  const payment = event.payload?.payment?.entity;
  try {
    if (payment?.id && ["payment.authorized", "payment.captured", "order.paid"].includes(event.event)) {
      await settlePayment(payment.id);
    } else if (payment?.order_id && event.event === "payment.failed") {
      // Only automatic payments are started again by us. In the payment window people simply try again.
      const [invoice] = await db
        .select()
        .from(subscriptionInvoices)
        .where(and(eq(subscriptionInvoices.providerOrderId, payment.order_id), isNotNull(subscriptionInvoices.chargeAfter)));
      if (invoice) await chargeFailed(invoice, payment.error_description ?? "The bank refused", new Date());
    }
    await db.update(webhookEvents).set({ handledAt: new Date(), lastError: null }).where(eq(webhookEvents.eventId, eventId));
  } catch (err) {
    const lastError = err instanceof AppError ? err.message : paymentErrorText(err);
    await db.update(webhookEvents).set({ lastError }).where(eq(webhookEvents.eventId, eventId));
    // Sending it again would not help a payment that needs a person to look at it.
    if (!(err instanceof AppError)) throw err;
  }
}

/** Everything about billing that has to happen by itself. One restaurant's problem never stops the others. */
export async function runBilling(now = new Date()) {
  const problems: string[] = [];
  const attempt = async (what: string, work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (err) {
      problems.push(`${what}: ${err instanceof AppError ? err.message : paymentErrorText(err)}`);
    }
  };

  await voidStaleInvoices(now);
  const isRunning = and(isNull(tenants.closedAt), isNull(tenants.suspendedAt), eq(subscriptions.isFree, false));
  const running = await db
    .select({ id: tenants.id, slug: tenants.slug })
    .from(tenants)
    .innerJoin(subscriptions, eq(subscriptions.tenantId, tenants.id))
    .where(isRunning);
  for (const tenant of running) {
    await attempt(`${tenant.slug} renewal`, () => renewIfDue(tenant.id, now));
    await attempt(`${tenant.slug} reminder`, () => remind(tenant.id, now));
  }

  if (paymentMode() !== "off") {
    const automatic = await db
      .select({ id: subscriptionInvoices.id })
      .from(subscriptionInvoices)
      .innerJoin(subscriptions, eq(subscriptions.tenantId, subscriptionInvoices.tenantId))
      .innerJoin(tenants, eq(tenants.id, subscriptionInvoices.tenantId))
      .where(
        and(
          isRunning,
          eq(subscriptionInvoices.status, "open"),
          eq(subscriptionInvoices.kind, "renewal"),
          isNotNull(subscriptions.autopayToken),
        ),
      );
    for (const { id } of automatic) await attempt(`automatic payment ${id}`, () => collectAutomatically(id, now));
  }
  if (paymentMode() === "razorpay") {
    // Someone may have paid and closed the window before we heard about it.
    const started = await db
      .select()
      .from(subscriptionInvoices)
      .where(
        and(
          eq(subscriptionInvoices.status, "open"),
          isNotNull(subscriptionInvoices.providerOrderId),
          isNull(subscriptionInvoices.chargeAfter),
          gt(subscriptionInvoices.updatedAt, hoursFrom(now, -24)),
        ),
      );
    for (const invoice of started) {
      await attempt(`payment check ${invoice.id}`, async () => {
        const { paymentId } = await findOrderPayment(invoice.providerOrderId!);
        if (paymentId) await settlePayment(paymentId);
      });
    }
  }
  if (problems.length > 0) throw new Error(problems.join("\n").slice(0, 2000));
}

