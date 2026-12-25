import crypto from "node:crypto";
import Razorpay from "razorpay";
import { sameText } from "@/lib/two-step";

// Thin adapter around the payment company, so billing rules never touch the
// Razorpay SDK directly. Card details are typed into Razorpay's own window and
// never reach this server.

let client: Razorpay | null = null;

/**
 * "test" lets a developer press "Pay" without a Razorpay account. It cannot be
 * switched on in a live build, where it would give the product away.
 */
export function paymentMode(): "razorpay" | "test" | "off" {
  if (process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) return "razorpay";
  return process.env.NODE_ENV === "production" ? "off" : "test";
}

function getClient() {
  if (paymentMode() !== "razorpay") throw new Error("Razorpay is not configured (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET missing)");
  client ??= new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID!, key_secret: process.env.RAZORPAY_KEY_SECRET });
  return client;
}

const hmac = (secret: string, text: string) => crypto.createHmac("sha256", secret).update(text).digest("hex");

export function verifyPaymentSignature(params: { orderId: string; paymentId: string; signature: string }) {
  return sameText(hmac(process.env.RAZORPAY_KEY_SECRET!, `${params.orderId}|${params.paymentId}`), params.signature);
}

export const isSignedBy = (secret: string, text: string, signature: string) => sameText(hmac(secret, text), signature);

export function verifyWebhookSignature(rawBody: string, signature: string) {
  return isSignedBy(process.env.RAZORPAY_WEBHOOK_SECRET!, rawBody, signature);
}

/** True when Razorpay clearly said no. After a timeout the money may still have moved. */
export function wasRefused(err: unknown) {
  const status = (err as { statusCode?: number } | null)?.statusCode;
  return status !== undefined && status >= 400 && status < 500;
}
export function paymentErrorText(err: unknown) {
  const text = (err as { error?: { description?: string } } | null)?.error?.description ?? (err instanceof Error ? err.message : "");
  return (text || "The payment company did not answer").slice(0, 300);
}

type Bill = { id: string; tenantId: string; paise: number };
const orderBase = (bill: Bill) => ({
  amount: bill.paise,
  currency: "INR",
  receipt: bill.id,
  notes: { invoice_id: bill.id, tenant_id: bill.tenantId },
});

/** With `autopay`, paying it also gives permission for later payments up to `maxPaise`. */
export async function createPaymentOrder(bill: Bill, autopay?: { customer: string; maxPaise: number }) {
  const order = await getClient().orders.create({
    ...orderBase(bill),
    ...(autopay
      ? {
          customer_id: autopay.customer,
          token: { max_amount: autopay.maxPaise, expire_at: Math.floor(Date.now() / 1000) + 10 * 365 * 86_400, frequency: "as_presented" },
        }
      : {}),
  } as Parameters<Razorpay["orders"]["create"]>[0]);
  return order.id;
}

export async function createCustomer(who: { name: string; email: string; contact: string }) {
  const customer = await getClient().customers.create({ ...who, fail_existing: 0 });
  return customer.id;
}

/** Banks must tell the customer about 36 hours before money is taken without them. */
export const AUTOPAY_NOTICE_HOURS = 37;

export async function announceCharge(bill: Bill, token: string, chargeAt: Date) {
  const order = await getClient().orders.create({
    ...orderBase(bill),
    payment_capture: true,
    notification: { token_id: token, payment_after: Math.floor(chargeAt.getTime() / 1000) },
  } as unknown as Parameters<Razorpay["orders"]["create"]>[0]);
  return order.id;
}

export async function chargeAnnounced(
  bill: Bill,
  input: { orderId: string; customer: string; token: string; email: string; contact: string; description: string },
) {
  await getClient().payments.createRecurringPayment({
    email: input.email,
    contact: input.contact,
    amount: bill.paise,
    currency: "INR",
    order_id: input.orderId,
    customer_id: input.customer,
    token: input.token,
    recurring: true,
    description: input.description,
    notes: { invoice_id: bill.id, tenant_id: bill.tenantId },
  } as unknown as Parameters<Razorpay["payments"]["createRecurringPayment"]>[0]);
}

export type ProviderPayment = {
  id: string;
  orderId: string | null;
  status: string;
  paise: number;
  currency: string;
  invoiceId: string | null;
  autopay?: { customer: string; token: string };
};

/** Asks Razorpay itself, so nothing a browser or webhook claims is taken on trust. */
export async function fetchPayment(paymentId: string): Promise<ProviderPayment> {
  let payment = await getClient().payments.fetch(paymentId);
  if (payment.status === "authorized") {
    payment = await getClient().payments.capture(paymentId, payment.amount, payment.currency);
  }
  const order = payment.order_id ? await getClient().orders.fetch(payment.order_id) : null;
  const { token_id: token, customer_id: customer } = payment as { token_id?: string; customer_id?: string };
  return {
    id: payment.id,
    orderId: payment.order_id ?? null,
    status: payment.status,
    paise: Number(payment.amount),
    currency: payment.currency,
    invoiceId: (order?.notes as Record<string, string> | undefined)?.invoice_id ?? null,
    autopay: token && customer ? { token, customer } : undefined,
  };
}

/** The successful payment of an order, or whether one may still arrive. */
export async function findOrderPayment(orderId: string): Promise<{ paymentId?: string; undecided: boolean }> {
  const { items } = await getClient().orders.fetchPayments(orderId);
  const good = items.find((p) => p.status === "captured" || p.status === "authorized");
  return { paymentId: good?.id, undecided: items.some((p) => p.status === "created") };
}

export async function refundPayment(paymentId: string) {
  const payment = await getClient().payments.fetch(paymentId);
  // Asking twice after a lost answer must not fail, nor pay back twice.
  if (payment.status === "refunded") return;
  await getClient().payments.refund(paymentId, {});
}
