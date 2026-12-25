import { NextResponse } from "next/server";
import { getWebhookSecret, handleGuestWebhook } from "@/db/queries/guest-payments";
import { isSignedBy } from "@/lib/payments";
import { isUuid } from "@/lib/utils";

/** A restaurant's own Razorpay account tells us about its diners' payments here. The payment is still looked up at Razorpay. */
export async function POST(request: Request, { params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params;
  const secret = isUuid(tenantId) ? await getWebhookSecret(tenantId) : null;
  if (!secret) return NextResponse.json({ error: "Webhook not configured" }, { status: 404 });
  const rawBody = await request.text();
  if (!isSignedBy(secret, rawBody, request.headers.get("x-razorpay-signature") ?? "")) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }
  const eventId = request.headers.get("x-razorpay-event-id");
  if (!eventId) return NextResponse.json({ error: "No event id" }, { status: 400 });
  try {
    await handleGuestWebhook(tenantId, eventId.slice(0, 100), JSON.parse(rawBody));
  } catch (err) {
    console.error("Razorpay webhook of a restaurant failed:", err instanceof Error ? err.message : err);
    // Anything but a success makes Razorpay send it again later.
    return NextResponse.json({ error: "Try again" }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}
