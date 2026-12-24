import crypto from "node:crypto";
import Razorpay from "razorpay";

// Thin adapter around the payment provider so order/checkout logic never
// touches the Razorpay SDK directly — swapping providers later is a change
// confined to this file.

let client: Razorpay | null = null;

function getClient() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    throw new Error("Razorpay is not configured (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET missing)");
  }
  client ??= new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
  return client;
}

/** Amount is the order total in rupees; Razorpay expects paise. */
export async function createPaymentOrder(amount: number, receipt: string) {
  const order = await getClient().orders.create({
    amount: Math.round(amount * 100),
    currency: "INR",
    receipt,
  });
  return order;
}

export function verifyPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
}) {
  const expected = crypto
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET!)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest("hex");
  return expected === params.signature;
}

export function verifyWebhookSignature(rawBody: string, signature: string) {
  const expected = crypto
    .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET!)
    .update(rawBody)
    .digest("hex");
  return expected === signature;
}
