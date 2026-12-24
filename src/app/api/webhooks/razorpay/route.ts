import { NextResponse } from "next/server";
import { verifyWebhookSignature } from "@/lib/payments";

/**
 * Stub: verifies the raw-body signature so the plumbing is correct, but does not
 * yet look up an order or call updateOrderPayment — wire that in once the
 * PayNowButton / createPaymentOrder flow is built on the checkout confirmation page.
 */
export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-razorpay-signature");

  if (!signature || !process.env.RAZORPAY_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Webhook not configured" }, { status: 501 });
  }

  if (!verifyWebhookSignature(rawBody, signature)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  return NextResponse.json({ received: true });
}
