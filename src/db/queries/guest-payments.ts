import { and, desc, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { onlinePayments, orders, paymentAccounts, payments, tenants } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { issueBillIn, nextDocumentNumber, refundTax } from "@/db/queries/billing";
import { getLiveBill, getOrderMoney, lockOrder, recalculateOrder } from "@/db/queries/orders";
import { handleOnce } from "@/db/queries/webhooks";
import { lockRequest, type Actor, type Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import {
  checkKeys,
  createGatewayOrder,
  createGatewayRefund,
  getGatewayPayment,
  getPaymentsOfOrder,
  getRefundsOfPayment,
  type GatewayKeys,
  type GatewayRefund,
} from "@/lib/guest-gateway";
import { fromPaise, toPaise } from "@/lib/money";
import { paymentErrorText, wasRefused } from "@/lib/payments";
import { seal, unseal } from "@/lib/two-step";

// Diners paying online, straight into the restaurant's own Razorpay account.
// The browser and webhooks only ever say "look at this payment"; what is true is
// always asked from Razorpay. However often that happens, `online_payments` and
// the unique `payments.provider_id` count each payment and refund once.

type Tenant = typeof tenants.$inferSelect;
type OnlinePayment = typeof onlinePayments.$inferSelect;

/** Test payments need no account. They do not exist in a live build, where food would be free. */
const TEST_KEY = "test";
const testAllowed = () => process.env.NODE_ENV !== "production";

// ============ The restaurant's Razorpay account ============

export async function getPaymentAccount(tenantId: string) {
  const [account] = await db.select().from(paymentAccounts).where(eq(paymentAccounts.tenantId, tenantId));
  return account ?? null;
}

export async function guestPaymentMode(tenantId: string): Promise<"razorpay" | "test" | "off"> {
  const account = await getPaymentAccount(tenantId);
  if (account) return account.enabled ? "razorpay" : "off";
  return testAllowed() ? "test" : "off";
}

/** Keys for money that already moved also work while new payments are switched off. */
async function keysFor(tenantId: string, keyId: string): Promise<GatewayKeys | "test"> {
  if (keyId === TEST_KEY) {
    if (testAllowed()) return "test";
    throw new AppError("This was a test payment");
  }
  const account = await getPaymentAccount(tenantId);
  if (!account || account.keyId !== keyId) {
    throw new AppError("This was paid into a Razorpay account that is no longer connected. Handle it in that account");
  }
  return { keyId, keySecret: unseal(account.keySecret) };
}

export async function savePaymentAccount(
  actor: { tenantId: string; userId: string },
  input: { keyId: string; keySecret: string; webhookSecret: string; enabled: boolean },
) {
  const old = await getPaymentAccount(actor.tenantId);
  const sameKey = old?.keyId === input.keyId;
  // Secrets are never shown again, so an empty field means "keep it".
  const keySecret = input.keySecret || (sameKey ? unseal(old.keySecret) : "");
  const webhookSecret = input.webhookSecret || (old ? unseal(old.webhookSecret) : "");
  if (!keySecret) throw new AppError("Enter the key secret that belongs to this key");
  if (!webhookSecret) throw new AppError("Enter the webhook secret");
  if (old && !sameKey) {
    const [open] = await db
      .select({ id: onlinePayments.id })
      .from(onlinePayments)
      .where(and(eq(onlinePayments.tenantId, actor.tenantId), eq(onlinePayments.keyId, old.keyId), eq(onlinePayments.status, "returning")))
      .limit(1);
    if (open) throw new AppError("Money is still being given back from the old account. Try again when that is done");
  }
  try {
    await checkKeys({ keyId: input.keyId, keySecret });
  } catch (err) {
    if (wasRefused(err)) throw new AppError("Razorpay does not accept these keys. Copy them again from your Razorpay dashboard");
    throw new AppError("Razorpay did not answer. Please try again in a minute");
  }
  const values = { keyId: input.keyId, keySecret: seal(keySecret), webhookSecret: seal(webhookSecret), enabled: input.enabled, updatedAt: new Date() };
  await db.transaction(async (tx) => {
    await tx
      .insert(paymentAccounts)
      .values({ tenantId: actor.tenantId, ...values })
      .onConflictDoUpdate({ target: paymentAccounts.tenantId, set: values });
    await logAudit(tx, actor, "payments.account", `${input.enabled ? "Switched on" : "Switched off"} online payment with Razorpay key ${input.keyId}`);
  });
}

export async function getWebhookSecret(tenantId: string) {
  const account = await getPaymentAccount(tenantId);
  return account && unseal(account.webhookSecret);
}

// ============ Paying ============

const orderScope = (row: { tenantId: string; outletId: string }) => ({ tenantId: row.tenantId, outletId: row.outletId, userId: null });

/** What the payment window needs. The same unpaid try is used again, so two tabs do not become two payments. */
export async function startGuestPayment(tenant: Pick<Tenant, "id">, orderId: string) {
  const mode = await guestPaymentMode(tenant.id);
  if (mode === "off") throw new AppError("Online payment is not possible here. Please pay at the restaurant");
  const [order] = await db.select().from(orders).where(and(eq(orders.id, orderId), eq(orders.tenantId, tenant.id)));
  if (!order) throw new AppError("This order was not found");
  if (order.status === "cancelled") throw new AppError("This order was cancelled");
  const due = toPaise(order.total) - (await getOrderMoney(db, orderId)).received;
  if (due <= 0) throw new AppError("This order is already paid");
  if (due < 100) throw new AppError("This amount is too small to pay online");

  const keyId = mode === "test" ? TEST_KEY : (await getPaymentAccount(tenant.id))!.keyId;
  const amount = fromPaise(due);
  const findOpen = async (tx: Pick<Tx, "select">) => {
    const [open] = await tx
      .select()
      .from(onlinePayments)
      .where(
        and(
          eq(onlinePayments.orderId, orderId),
          eq(onlinePayments.status, "started"),
          eq(onlinePayments.amount, amount),
          eq(onlinePayments.keyId, keyId),
        ),
      )
      .orderBy(desc(onlinePayments.createdAt))
      .limit(1);
    return open && { id: open.id, providerOrderId: open.providerOrderId, keyId, paise: due, mode };
  };
  const open = await findOpen(db);
  if (open) return open;

  const id = crypto.randomUUID();
  const keys = await keysFor(tenant.id, keyId);
  let providerOrderId = `test_order_${id}`;
  if (keys !== "test") {
    try {
      providerOrderId = await createGatewayOrder(keys, { paise: due, receipt: id, notes: { order_id: orderId } });
    } catch (err) {
      console.error("Razorpay order for a guest failed:", paymentErrorText(err));
      throw new AppError("The payment company did not answer. Please try again in a minute");
    }
  }
  return db.transaction(async (tx) => {
    // Two taps at the same moment: the second one uses what the first one made.
    await lockRequest(tx, orderId, "online payment");
    const other = await findOpen(tx);
    if (other) return other;
    await tx.insert(onlinePayments).values({ id, tenantId: tenant.id, outletId: order.outletId, orderId, amount, keyId, providerOrderId });
    return { id, providerOrderId, keyId, paise: due, mode };
  });
}

/**
 * Counts a payment that really arrived. Safe to call any number of times, from
 * the browser, the webhook and the background check at the same moment.
 */
async function applyPayment(row: OnlinePayment, providerPaymentId: string) {
  const result = await db.transaction(async (tx) => {
    const order = await lockOrder(tx, row, row.orderId);
    const [current] = await tx.select().from(onlinePayments).where(eq(onlinePayments.id, row.id)).for("update");
    if (current.status !== "started") {
      if (current.providerPaymentId !== providerPaymentId) {
        throw new AppError(`Payment ${providerPaymentId} arrived for a try that was already paid. Refund it in Razorpay`);
      }
      return current;
    }
    const scope = orderScope(row);
    const update = async (status: "paid" | "returning") =>
      (
        await tx
          .update(onlinePayments)
          .set({ status, providerPaymentId, lastError: null, updatedAt: new Date() })
          .where(eq(onlinePayments.id, row.id))
          .returning()
      )[0];

    const { received } = await getOrderMoney(tx, order.id);
    const amount = toPaise(row.amount);
    const hasBill = !!(await getLiveBill(tx, order.id));
    // Cancelled, or paid in another way while the guest had the payment window open.
    const fits = order.status !== "cancelled" && toPaise(order.total) - received >= amount && (hasBill || received === 0);
    if (!fits) {
      await logAudit(tx, scope, "payment.online_return", `₹${row.amount} arrived online but was not due any more. It goes back to the guest`, order.id);
      return update("returning");
    }
    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, row.tenantId));
    const bill = await issueBillIn(tx, tenant, scope, order.id);
    await tx.insert(payments).values({
      tenantId: row.tenantId,
      outletId: row.outletId,
      orderId: order.id,
      billId: bill.id,
      method: "online",
      amount: row.amount,
      reference: providerPaymentId,
      providerId: providerPaymentId,
    });
    await logAudit(tx, scope, "payment.online", `Guest paid ₹${row.amount} online (${providerPaymentId})`, order.id);
    await recalculateOrder(tx, order.id);
    return update("paid");
  });
  if (result.status === "returning") {
    // The background check tries again when this does not work now.
    await returnMoney(result).catch((err) => console.error("Giving money back failed:", paymentErrorText(err)));
  }
  return result;
}

/** Looks a payment up at Razorpay and counts it if it is one of ours and complete. */
export async function settleGuestPayment(tenantId: string, providerPaymentId: string) {
  const account = await getPaymentAccount(tenantId);
  if (!account) return null;
  const payment = await getGatewayPayment(
    { keyId: account.keyId, keySecret: unseal(account.keySecret) },
    providerPaymentId,
  );
  if (!payment.order_id) return null;
  const [row] = await db
    .select()
    .from(onlinePayments)
    .where(and(eq(onlinePayments.providerOrderId, payment.order_id), eq(onlinePayments.tenantId, tenantId)));
  // Other payments on the same Razorpay account are not ours to judge.
  if (!row) return null;
  // "refunded" was captured first; if we never heard of it, the refund is found right after.
  if (payment.status !== "captured" && payment.status !== "refunded") return null;
  if (payment.currency !== "INR" || payment.amount !== toPaise(row.amount)) {
    throw new AppError(`Payment ${providerPaymentId} is not the amount of its order`);
  }
  const settled = await applyPayment(row, payment.id);
  if (payment.status === "refunded" && settled.status === "paid") await syncRefunds(tenantId, payment.id);
  return settled;
}

/** Only on a developer's computer, for a restaurant without Razorpay keys. */
export async function payTestPayment(tenant: Pick<Tenant, "id">, orderId: string) {
  const started = await startGuestPayment(tenant, orderId);
  if (started.mode !== "test") throw new AppError("Test payments are switched off");
  const [row] = await db.select().from(onlinePayments).where(eq(onlinePayments.id, started.id));
  return applyPayment(row, `test_pay_${row.id}`);
}

// ============ Giving money back ============

/** The whole of a payment that was never counted on its order. */
async function returnMoney(row: OnlinePayment) {
  const keys = await keysFor(row.tenantId, row.keyId);
  if (keys !== "test") {
    const payment = await getGatewayPayment(keys, row.providerPaymentId!);
    if (payment.status !== "refunded") {
      await createGatewayRefund(keys, row.providerPaymentId!, toPaise(row.amount), `return-${row.id}`, { reason: "Order was not due any more" });
    }
  }
  await db
    .update(onlinePayments)
    .set({ status: "returned", lastError: null, updatedAt: new Date() })
    .where(and(eq(onlinePayments.id, row.id), eq(onlinePayments.status, "returning")));
}

/** Writes a refund that Razorpay has accepted into our books, once. */
async function recordRefund(
  payment: typeof payments.$inferSelect,
  refund: { id: string; paise: number; reason: string; userId: string | null },
) {
  await db.transaction(async (tx) => {
    await lockOrder(tx, payment, payment.orderId);
    const [known] = await tx.select({ id: payments.id }).from(payments).where(eq(payments.providerId, refund.id));
    if (known) return;
    const bill = (await getLiveBill(tx, payment.orderId))!;
    const { refunded } = await getOrderMoney(tx, payment.orderId);
    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, payment.tenantId));
    const creditNoteNumber = await nextDocumentNumber(tx, payment.outletId, "credit", tenant.timezone);
    await tx.insert(payments).values({
      tenantId: payment.tenantId,
      outletId: payment.outletId,
      orderId: payment.orderId,
      billId: bill.id,
      kind: "refund",
      method: "online",
      amount: fromPaise(refund.paise),
      taxAmount: fromPaise(refundTax(bill, refunded, refund.paise)),
      originalPaymentId: payment.id,
      reason: refund.reason,
      reference: refund.id,
      providerId: refund.id,
      creditNoteNumber,
      receivedBy: refund.userId,
    });
    await logAudit(
      tx,
      { tenantId: payment.tenantId, outletId: payment.outletId, userId: refund.userId },
      "payment.refund",
      `Refunded ₹${fromPaise(refund.paise)} online with credit note ${creditNoteNumber}: ${refund.reason}`,
      payment.orderId,
    );
    await recalculateOrder(tx, payment.orderId);
  });
}

const refundReason = (refund: GatewayRefund) =>
  (!Array.isArray(refund.notes) && refund.notes?.reason) || "Given back in the Razorpay dashboard";

/** Writes down refunds we do not know yet: made in Razorpay itself, or whose answer got lost. Gives all that count. */
async function syncRefunds(tenantId: string, providerPaymentId: string): Promise<GatewayRefund[]> {
  const [payment] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.tenantId, tenantId), eq(payments.providerId, providerPaymentId), eq(payments.kind, "payment")));
  if (!payment) return [];
  const [row] = await db.select().from(onlinePayments).where(eq(onlinePayments.providerPaymentId, providerPaymentId));
  const keys = await keysFor(tenantId, row.keyId);
  if (keys === "test") return [];
  const refunds = (await getRefundsOfPayment(keys, providerPaymentId)).filter((r) => r.status !== "failed").reverse();
  for (const refund of refunds) {
    await recordRefund(payment, { id: refund.id, paise: refund.amount, reason: refundReason(refund), userId: null });
  }
  return refunds;
}

export async function refundOnlinePayment(
  actor: Actor,
  orderId: string,
  paymentId: string,
  input: { amount: number; reason: string; /** What the person saw as still refundable. */ left?: number; requestKey?: string },
) {
  const find = async () => {
    const rows = await db
      .select()
      .from(payments)
      .where(and(eq(payments.orderId, orderId), eq(payments.tenantId, actor.tenantId), eq(payments.outletId, actor.outletId)));
    const payment = rows.find((p) => p.id === paymentId && p.kind === "payment" && p.method === "online");
    if (!payment) throw new AppError("This payment was not found");
    const refunded = rows.filter((p) => p.originalPaymentId === paymentId).reduce((sum, p) => sum + toPaise(p.amount), 0);
    return { payment, refunded };
  };
  const { payment } = await find();
  const [row] = await db.select().from(onlinePayments).where(eq(onlinePayments.providerPaymentId, payment.providerId!));
  const keys = await keysFor(actor.tenantId, row.keyId);
  const amount = toPaise(input.amount);
  try {
    // An earlier refund whose answer got lost has to count before deciding what is left.
    const made = await syncRefunds(actor.tenantId, payment.providerId!);
    // The same form sent again: the first time did work, only its answer got lost.
    const before = input.requestKey && made.find((r) => !Array.isArray(r.notes) && r.notes?.request === input.requestKey);
    if (before) {
      if (before.amount === amount) return;
      throw new AppError(`Your first try did work: ₹${fromPaise(before.amount)} was given back. Open this page again before giving more`);
    }
    const { refunded } = await find();
    const left = toPaise(payment.amount) - refunded;
    if (left <= 0) throw new AppError("This payment was already refunded");
    if (input.left !== undefined && toPaise(input.left) !== left) {
      throw new AppError("Somebody just gave money back on this payment. Load the page again to see it");
    }
    if (!(amount >= 100) || amount > left) throw new AppError(`Enter an amount from ₹1 to ₹${fromPaise(left)}`);
    // Two people pressing at the same moment send the same key, and get the same single refund.
    const key = `refund-${payment.id}-${refunded}-${amount}`;
    const refund =
      keys === "test"
        ? { id: `test_${key}`, amount, status: "processed" }
        : await createGatewayRefund(keys, payment.providerId!, amount, key, {
            reason: input.reason,
            ...(input.requestKey ? { request: input.requestKey } : {}),
          });
    if (refund.status === "failed") throw new AppError("Razorpay could not make this refund. Look in your Razorpay dashboard");
    await recordRefund(payment, { id: refund.id, paise: refund.amount, reason: input.reason, userId: actor.userId });
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (wasRefused(err)) throw new AppError(`Razorpay did not accept this: ${paymentErrorText(err)}`);
    console.error("Online refund without an answer:", paymentErrorText(err));
    throw new AppError("Razorpay did not answer. Press the button again in a minute; the guest cannot be paid twice");
  }
}

// ============ Hearing from Razorpay ============

type GuestEvent = {
  event: string;
  payload?: { payment?: { entity?: { id?: string } }; refund?: { entity?: { id?: string; payment_id?: string } } };
};

export async function handleGuestWebhook(tenantId: string, eventId: string, event: GuestEvent) {
  // Each restaurant is its own Razorpay customer, so its event ids get their own space.
  await handleOnce(`${tenantId}:${eventId}`, `guest ${event.event}`, async () => {
    const paymentId = event.payload?.payment?.entity?.id;
    const refund = event.payload?.refund?.entity;
    if (paymentId && ["payment.authorized", "payment.captured", "order.paid"].includes(event.event)) {
      await settleGuestPayment(tenantId, paymentId);
    } else if (refund?.payment_id && ["refund.created", "refund.processed"].includes(event.event)) {
      await syncRefunds(tenantId, refund.payment_id);
    } else if (refund?.id && event.event === "refund.failed") {
      const [known] = await db.select().from(payments).where(and(eq(payments.tenantId, tenantId), eq(payments.providerId, refund.id)));
      if (!known) return;
      const text = `Razorpay could not give back ₹${known.amount}. Return it to the guest in another way`;
      await db.transaction((tx) => logAudit(tx, orderScope(known), "payment.refund_failed", text, known.orderId));
      throw new AppError(text);
    }
  });
}

/** For guests who paid and closed the page before we heard of it, and for money that still has to go back. */
export async function recheckGuestPayments(now = new Date()) {
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
  const problems: string[] = [];
  const rows = await db
    .select()
    .from(onlinePayments)
    .where(
      or(
        eq(onlinePayments.status, "returning"),
        and(
          eq(onlinePayments.status, "started"),
          sql`${onlinePayments.keyId} <> ${TEST_KEY}`,
          gt(onlinePayments.createdAt, ago(2 * 24 * 60)),
          lt(onlinePayments.updatedAt, ago(2)),
          // Often in the first hour, then once an hour.
          or(gt(onlinePayments.createdAt, ago(60)), lt(onlinePayments.updatedAt, ago(60))),
        ),
      ),
    )
    .orderBy(onlinePayments.updatedAt)
    .limit(200);
  for (const row of rows) {
    try {
      if (row.status === "returning") {
        await returnMoney(row);
        continue;
      }
      await db.update(onlinePayments).set({ updatedAt: now }).where(eq(onlinePayments.id, row.id));
      const keys = await keysFor(row.tenantId, row.keyId);
      if (keys === "test") continue;
      const good = (await getPaymentsOfOrder(keys, row.providerOrderId)).find((p) => ["captured", "authorized", "refunded"].includes(p.status));
      if (good) await settleGuestPayment(row.tenantId, good.id);
    } catch (err) {
      const text = err instanceof AppError ? err.message : paymentErrorText(err);
      await db.update(onlinePayments).set({ lastError: text, updatedAt: now }).where(eq(onlinePayments.id, row.id));
      problems.push(`online payment ${row.id}: ${text}`);
    }
  }
  if (problems.length > 0) throw new Error(problems.join("\n").slice(0, 2000));
}

/** Money of this order that did not fit and goes, or went, back to the guest. */
export const getReturnedPayments = (orderId: string) =>
  db
    .select()
    .from(onlinePayments)
    .where(and(eq(onlinePayments.orderId, orderId), inArray(onlinePayments.status, ["returning", "returned"])))
    .orderBy(onlinePayments.createdAt);
