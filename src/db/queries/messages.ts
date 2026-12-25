import { and, count, desc, eq, inArray, lt, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { messages, tenants, users, type orders, type reservations } from "@/db/schema";
import { queueEmail } from "@/db/queries/emails";
import type { Tx } from "@/db/tx";
import { formatDateTime } from "@/lib/format";
import { siteUrl } from "@/lib/mail";
import { fillText, type MessageKind } from "@/lib/message-texts";
import { channelFor, deliverMessage } from "@/lib/messaging";
import { shortId } from "@/lib/order-label";

const MAX_ATTEMPTS = 4;

type Notice = {
  tenantId: string;
  phone: string | null;
  customerId: string | null;
  kind: MessageKind;
  params: string[];
  subject: string;
  /** Same key, same message: sent only once. */
  onceKey: string;
};

/**
 * Tells a guest something, by SMS or WhatsApp if that is set up and otherwise by
 * mail if they have an account. Joins the caller's transaction, so nobody hears
 * about something that was rolled back.
 */
async function notify(tx: Tx, notice: Notice) {
  const { tenantId, phone, customerId, kind, params, subject, onceKey } = notice;
  if (phone && /^[6-9]\d{9}$/.test(phone) && channelFor(kind)) {
    await tx.insert(messages).values({ tenantId, phone, kind, params, onceKey }).onConflictDoNothing({ target: messages.onceKey });
    return;
  }
  if (!customerId) return;
  const [user] = await tx.select().from(users).where(eq(users.id, customerId));
  if (user?.email && user.emailVerified) await queueEmail(tx, { to: user.email, subject, body: fillText(kind, params), onceKey });
}

const findTenant = async (tx: Tx, tenantId: string) =>
  (await tx.select({ name: tenants.name, slug: tenants.slug, timezone: tenants.timezone }).from(tenants).where(eq(tenants.id, tenantId)))[0];

/** Without our own web address there is no link to send. That must never stop an order. */
const hasAddress = () => !!process.env.APP_URL || process.env.NODE_ENV !== "production";

/** Called on every change of an order; decides itself whether this one is worth a message. */
export async function notifyOrder(tx: Tx, order: typeof orders.$inferSelect, event?: "on_way") {
  const kind: MessageKind | null = event
    ? "order_on_way"
    : order.status === "cancelled"
      ? "order_cancelled"
      : // Guests at a table see their order on the phone in their hand and get the food brought.
        order.orderType === "dine_in"
        ? null
        : order.status === "pending" && order.source === "online"
          ? "order_received"
          : order.status === "ready" && order.orderType === "takeaway"
            ? "order_ready"
            : null;
  if (!kind || (!order.guestPhone && !order.customerId) || !hasAddress()) return;
  const { name, slug } = await findTenant(tx, order.tenantId);
  const link = siteUrl(`/${slug}/orders/${order.id}`);
  await notify(tx, {
    tenantId: order.tenantId,
    phone: order.guestPhone,
    customerId: order.customerId,
    kind,
    params: kind === "order_received" ? [name, shortId(order.id), order.total, link] : [name, shortId(order.id), link],
    subject: `${name}: your order ${shortId(order.id)}`,
    onceKey: `${kind}:${order.id}`,
  });
}

export async function notifyBooking(
  tx: Tx,
  booking: typeof reservations.$inferSelect,
  kind: "booking_confirmed" | "booking_waiting" | "booking_cancelled",
) {
  if (!hasAddress()) return;
  const { name, slug, timezone } = await findTenant(tx, booking.tenantId);
  const when = formatDateTime(booking.startsAt, timezone);
  const link = siteUrl(`/${slug}/book/${booking.id}`);
  await notify(tx, {
    tenantId: booking.tenantId,
    phone: booking.guestPhone,
    customerId: booking.customerId,
    kind,
    params: kind === "booking_cancelled" ? [name, when, link] : [name, when, String(booking.partySize), link],
    subject: `${name}: your booking for ${when}`,
    // Moving a booking to another time deserves a new message.
    onceKey: `${kind}:${booking.id}:${booking.startsAt.getTime()}`,
  });
}

export const queueLoginCode = (tx: Tx, phone: string, code: string, place: string) =>
  tx.insert(messages).values({ phone, kind: "login_code", params: [code, place] });

export async function sendWaitingMessages(now = new Date()) {
  // Taking them first, with a later retry time, means a crash or a second server never sends one twice at once.
  const due = await db
    .update(messages)
    .set({ attempts: sql`${messages.attempts} + 1`, sendAfter: sql`now() + make_interval(mins => 2 * (2 ^ ${messages.attempts})::int)` })
    .where(
      inArray(
        messages.id,
        db
          .select({ id: messages.id })
          .from(messages)
          .where(and(eq(messages.status, "waiting"), lte(messages.sendAfter, now)))
          .orderBy(messages.createdAt)
          .limit(20)
          .for("update", { skipLocked: true }),
      ),
    )
    .returning();
  // Together, so one slow answer does not hold up somebody's login code.
  await Promise.all(
    due.map(async (message) => {
      try {
        if (message.kind === "login_code" && now.getTime() - message.createdAt.getTime() > 10 * 60_000) throw new Error("The code is too old by now");
        const channel = await deliverMessage(message);
        // On a developer's computer the text stays readable at /dev/mail.
        await db
          .update(messages)
          .set({ status: "sent", channel, sentAt: new Date(), lastError: null, ...(channel === "test" ? {} : { params: [] }) })
          .where(eq(messages.id, message.id));
      } catch (err) {
        const giveUp = message.attempts >= MAX_ATTEMPTS || message.kind === "login_code";
        await db
          .update(messages)
          .set({
            status: giveUp ? "failed" : "waiting",
            lastError: String(err instanceof Error ? err.message : err).slice(0, 300),
            ...(message.kind === "login_code" ? { params: [] } : {}),
          })
          .where(eq(messages.id, message.id));
      }
    }),
  );
  return due.length;
}

export const getLatestMessages = (limit: number) => db.select().from(messages).orderBy(desc(messages.createdAt)).limit(limit);

export async function getMessageHealth() {
  const n = async (status: "waiting" | "failed") => {
    const recent = sql`${messages.createdAt} > now() - interval '7 days'`;
    const [row] = await db.select({ n: count() }).from(messages).where(and(eq(messages.status, status), recent));
    return row.n;
  };
  return { waiting: await n("waiting"), failed: await n("failed") };
}

/** They hold phone numbers, so they are not kept longer than a dispute may need. */
export const deleteOldMessages = () => db.delete(messages).where(lt(messages.createdAt, sql`now() - interval '90 days'`));
