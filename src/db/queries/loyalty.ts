import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { loyaltyEntries, orders, tenants } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import type { Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { fromPaise, toPaise } from "@/lib/money";

type Order = typeof orders.$inferSelect;
export type LoyaltyRules = Pick<typeof tenants.$inferSelect, "loyaltyEarn" | "loyaltyPointValue" | "loyaltyMinPoints">;

/** Points for an amount paid, in paise. Part of a point is not given. */
export const pointsFor = (paise: number, per100: number) => Math.floor((paise * per100) / 10_000);

/** Points the discount of this order really needs: dishes may have been removed after the points were used. */
export function pointsUsed(order: Pick<Order, "loyaltyPoints" | "discount" | "discountValue">) {
  const wanted = toPaise(order.discountValue ?? 0);
  if (order.loyaltyPoints === 0 || wanted === 0) return 0;
  return Math.min(order.loyaltyPoints, Math.ceil((toPaise(order.discount) * order.loyaltyPoints) / wanted));
}

export async function getPoints(tx: Pick<Tx, "select">, tenantId: string, phone: string) {
  const [row] = await tx
    .select({ points: sql<number>`COALESCE(SUM(${loyaltyEntries.points}), 0)::int` })
    .from(loyaltyEntries)
    .where(and(eq(loyaltyEntries.tenantId, tenantId), eq(loyaltyEntries.phone, phone)));
  return row.points;
}

/** So the same points cannot be used twice at the same moment. Taken after the order lock. */
export const lockGuest = (tx: Tx, tenantId: string, phone: string) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`points:${tenantId}:${phone}`}, 0))`);

/**
 * Brings the points of an order in line with what it is now: who the guest is,
 * what was paid and given back, whether it was cancelled. The caller holds the order lock.
 */
export async function syncPoints(tx: Tx, order: Order, money: { received: number; refunded: number }) {
  const booked = await tx
    .select({ phone: loyaltyEntries.phone, kind: loyaltyEntries.kind, points: sql<number>`SUM(${loyaltyEntries.points})::int` })
    .from(loyaltyEntries)
    .where(eq(loyaltyEntries.orderId, order.id))
    .groupBy(loyaltyEntries.phone, loyaltyEntries.kind);
  const phone = order.guestPhone;
  const isVoid = order.status === "cancelled" || order.paymentStatus === "refunded";
  const wanted = (forPhone: string, kind: string) => {
    if (forPhone !== phone || isVoid) return 0;
    if (kind === "redeem") return 0 - pointsUsed(order);
    return order.paymentStatus === "paid" ? pointsFor(money.received - money.refunded, order.loyaltyEarn) : 0;
  };
  const people = new Set([...booked.map((b) => b.phone), ...(phone ? [phone] : [])]);
  const rows = [...people].flatMap((person) =>
    (["earn", "redeem"] as const).flatMap((kind) => {
      const have = booked.find((b) => b.phone === person && b.kind === kind)?.points ?? 0;
      const points = wanted(person, kind) - have;
      return points === 0 ? [] : [{ tenantId: order.tenantId, phone: person, orderId: order.id, kind, points }];
    }),
  );
  if (rows.length > 0) await tx.insert(loyaltyEntries).values(rows);
}

/** Checks a wish to use points and says what they are worth. The caller holds the guest lock. */
export async function pricePoints(tx: Tx, tenantId: string, phone: string, points: number, subtotalPaise: number) {
  const [rules] = await tx.select().from(tenants).where(eq(tenants.id, tenantId));
  const value = toPaise(rules.loyaltyPointValue);
  const balance = await getPoints(tx, tenantId, phone);
  if (!Number.isInteger(points) || points < 1) throw new AppError("Enter how many points to use");
  if (points > balance) throw new AppError(`This guest has ${Math.max(balance, 0)} points`);
  if (points < rules.loyaltyMinPoints) throw new AppError(`At least ${rules.loyaltyMinPoints} points must be used at once`);
  if (value === 0) throw new AppError("Points have no value yet. An owner can set it under Loyalty");
  if ((points - 1) * value >= subtotalPaise) {
    throw new AppError(`This order needs at most ${Math.ceil(subtotalPaise / value)} points`);
  }
  return fromPaise(points * value);
}

/** The most points that make sense on this order; 0 when they cannot be used. */
export function usablePoints(rules: LoyaltyRules, balance: number, subtotal: string) {
  const value = toPaise(rules.loyaltyPointValue);
  if (value === 0) return 0;
  const most = Math.min(balance, Math.ceil(toPaise(subtotal) / value));
  return most >= rules.loyaltyMinPoints ? Math.max(most, 0) : 0;
}

export async function saveLoyaltyRules(actor: { tenantId: string; userId: string }, rules: LoyaltyRules) {
  await db.transaction(async (tx) => {
    await tx.update(tenants).set({ ...rules, updatedAt: new Date() }).where(eq(tenants.id, actor.tenantId));
    await logAudit(
      tx,
      actor,
      "loyalty.rules",
      rules.loyaltyEarn > 0
        ? `Loyalty: ${rules.loyaltyEarn} points for every ₹100, one point is worth ₹${rules.loyaltyPointValue}`
        : "Stopped giving loyalty points",
    );
  });
}

export async function adjustPoints(actor: { tenantId: string; userId: string }, phone: string, points: number, note: string) {
  await db.transaction(async (tx) => {
    await lockGuest(tx, actor.tenantId, phone);
    if ((await getPoints(tx, actor.tenantId, phone)) + points < 0) throw new AppError("The guest does not have that many points");
    await tx.insert(loyaltyEntries).values({ tenantId: actor.tenantId, phone, kind: "adjust", points, note, createdBy: actor.userId });
    await logAudit(tx, actor, "loyalty.adjust", `${points > 0 ? "Gave" : "Took"} ${Math.abs(points)} points, guest ending ${phone.slice(-4)}: ${note}`);
  });
}

/** Guests with points, newest activity first. The name is the one from their latest order. */
export async function getLoyalGuests(tenantId: string, opts: { phone?: string; limit: number }) {
  return db
    .select({
      phone: loyaltyEntries.phone,
      points: sql<number>`SUM(${loyaltyEntries.points})::int`,
      orders: sql<number>`COUNT(DISTINCT ${loyaltyEntries.orderId})::int`,
      lastAt: sql<string>`MAX(${loyaltyEntries.createdAt})`,
      name: sql<string | null>`(SELECT o.guest_name FROM orders o WHERE o.tenant_id = ${tenantId} AND o.guest_phone = "loyalty_entries"."phone"
        AND o.guest_name IS NOT NULL ORDER BY o.created_at DESC LIMIT 1)`,
    })
    .from(loyaltyEntries)
    .where(and(eq(loyaltyEntries.tenantId, tenantId), opts.phone ? sql`${loyaltyEntries.phone} LIKE ${`%${opts.phone}%`}` : undefined))
    .groupBy(loyaltyEntries.phone)
    .orderBy(desc(sql`MAX(${loyaltyEntries.createdAt})`))
    .limit(opts.limit);
}
