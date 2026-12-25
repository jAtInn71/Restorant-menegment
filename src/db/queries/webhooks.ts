import { eq } from "drizzle-orm";
import { db } from "@/db";
import { webhookEvents } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { paymentErrorText } from "@/lib/payments";

/** Handles each message from the payment company once. Problems stay visible under System health. */
export async function handleOnce(eventId: string, type: string, work: () => Promise<unknown>) {
  await db.insert(webhookEvents).values({ eventId, type }).onConflictDoNothing();
  const [known] = await db.select().from(webhookEvents).where(eq(webhookEvents.eventId, eventId));
  if (known.handledAt) return;
  try {
    await work();
    await db.update(webhookEvents).set({ handledAt: new Date(), lastError: null }).where(eq(webhookEvents.eventId, eventId));
  } catch (err) {
    const lastError = err instanceof AppError ? err.message : paymentErrorText(err);
    await db.update(webhookEvents).set({ lastError }).where(eq(webhookEvents.eventId, eventId));
    // Sending it again would not help a payment that needs a person to look at it.
    if (!(err instanceof AppError)) throw err;
  }
}
