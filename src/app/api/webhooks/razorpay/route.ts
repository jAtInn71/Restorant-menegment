import { NextResponse } from "next/server";
import { handleWebhook } from "@/lib/collect";
import { paymentMode, verifyWebhookSignature } from "@/lib/payments";

/** Razorpay tells us about payments here. The signature proves it is them; settlePayment still asks them again. */
export async function POST(request: Request) {
  if (paymentMode() !== "razorpay" || !process.env.RAZORPAY_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Webhook not configured" }, { status: 501 });
  }
  const rawBody = await request.text();
  if (!verifyWebhookSignature(rawBody, request.headers.get("x-razorpay-signature") ?? "")) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }
  const eventId = request.headers.get("x-razorpay-event-id");
  if (!eventId) return NextResponse.json({ error: "No event id" }, { status: 400 });
  try {
    await handleWebhook(eventId, JSON.parse(rawBody));
  } catch (err) {
    console.error("Razorpay webhook failed:", err instanceof Error ? err.message : err);
    // Anything but a success makes Razorpay send it again later.
    return NextResponse.json({ error: "Try again" }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}
