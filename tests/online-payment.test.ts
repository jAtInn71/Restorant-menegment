import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { POST } from "@/app/api/webhooks/razorpay/[tenantId]/route";
import { db } from "@/db";
import { bills, onlinePayments, orders, paymentAccounts, payments, webhookEvents } from "@/db/schema";
import { issueBill, recordPayment, refundPayment, reversePayment } from "@/db/queries/billing";
import {
  getPaymentAccount,
  getReturnedPayments,
  guestPaymentMode,
  payTestPayment,
  recheckGuestPayments,
  refundOnlinePayment,
  savePaymentAccount,
  settleGuestPayment,
  startGuestPayment,
} from "@/db/queries/guest-payments";
import { cancelOrder, createOrder } from "@/db/queries/orders";
import { makeRestaurant, openTestShift } from "./helpers";

type Restaurant = Awaited<ReturnType<typeof makeRestaurant>>;
const WEBHOOK_SECRET = "a-long-test-secret";

/** Behaves like Razorpay, as far as this app uses it. `lose` drops the next answer after doing the work. */
const razorpay = {
  orders: new Map<string, { amount: number }>(),
  payments: new Map<string, { id: string; order_id: string; status: string; amount: number; currency: string }>(),
  refunds: [] as { id: string; payment_id: string; amount: number; status: string; notes: Record<string, string>; key: string }[],
  lose: false,
  down: false,
  handle(method: string, path: string, body: Record<string, unknown> | undefined, headers: Headers) {
    const [, what, id, action] = path.split("?")[0].split("/");
    if (what === "orders" && method === "GET") {
      return id ? { items: [...this.payments.values()].filter((p) => p.order_id === id) } : { items: [] };
    }
    if (what === "orders") {
      const order = { id: `order_${crypto.randomUUID().slice(0, 14)}`, amount: body!.amount as number };
      this.orders.set(order.id, order);
      return order;
    }
    const payment = this.payments.get(id);
    if (!payment) return null;
    if (action === "capture") return Object.assign(payment, { status: "captured" });
    if (action === "refunds") return { items: this.refunds.filter((r) => r.payment_id === id).reverse() };
    if (action === "refund") {
      const key = headers.get("X-Refund-Idempotency")!;
      const same = this.refunds.find((r) => r.key === key);
      if (same) return same;
      const given = this.refunds.filter((r) => r.payment_id === id).reduce((sum, r) => sum + r.amount, 0);
      if (given + (body!.amount as number) > payment.amount) return null;
      const refund = {
        id: `rfnd_${crypto.randomUUID().slice(0, 14)}`,
        payment_id: id,
        amount: body!.amount as number,
        status: "processed",
        notes: body!.notes as Record<string, string>,
        key,
      };
      this.refunds.push(refund);
      if (given + refund.amount === payment.amount) payment.status = "refunded";
      return refund;
    }
    return payment;
  },
};

beforeEach(() => {
  Object.assign(razorpay, { lose: false, down: false });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (!url.startsWith("https://api.razorpay.com/v1")) throw new Error(`Unexpected address ${url}`);
    if (razorpay.down) throw new TypeError("fetch failed");
    const answer = razorpay.handle(init.method!, url.slice(27), init.body ? JSON.parse(init.body as string) : undefined, new Headers(init.headers));
    if (razorpay.lose) {
      razorpay.lose = false;
      throw new TypeError("connection lost");
    }
    return answer ? Response.json(answer) : Response.json({ error: { description: "Bad request" } }, { status: 400 });
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function connected() {
  const r = await makeRestaurant();
  await savePaymentAccount(r.actor, { keyId: `rzp_test_${r.tenant.id.slice(0, 8)}`, keySecret: "key-secret", webhookSecret: WEBHOOK_SECRET, enabled: true });
  return r;
}
const place = (r: Restaurant) =>
  createOrder(r.tenant, {
    outletId: r.outlet.id, source: "online", orderType: "takeaway", guestName: "Asha", guestPhone: "9876543210",
    items: [{ menuItemId: r.dish.id, quantity: 2 }],
  });
/** What the guest does in Razorpay's window. */
async function pay(r: Restaurant, orderId: string, status = "captured") {
  const started = await startGuestPayment(r.tenant, orderId);
  const id = `pay_${crypto.randomUUID().replaceAll("-", "").slice(0, 14)}`;
  razorpay.payments.set(id, { id, order_id: started.providerOrderId, status, amount: started.paise, currency: "INR" });
  return id;
}
async function webhook(r: Restaurant, event: string, payload: unknown, opts: { eventId?: string; secret?: string } = {}) {
  const body = JSON.stringify({ event, payload });
  const signature = createHmac("sha256", opts.secret ?? WEBHOOK_SECRET).update(body).digest("hex");
  const request = new Request("http://localhost/x", {
    method: "POST",
    body,
    headers: { "x-razorpay-signature": signature, "x-razorpay-event-id": opts.eventId ?? crypto.randomUUID() },
  });
  return (await POST(request, { params: Promise.resolve({ tenantId: r.tenant.id }) })).status;
}
const paid = (id: string) => ({ payment: { entity: { id } } });
const moneyOf = (orderId: string) => db.select().from(payments).where(eq(payments.orderId, orderId)).orderBy(payments.createdAt);
const orderNow = async (id: string) => (await db.select().from(orders).where(eq(orders.id, id)))[0];

describe("a guest pays online", () => {
  it("counts a payment once, however often and however fast it is reported", async () => {
    const r = await connected();
    const order = await place(r);
    const id = await pay(r, order.id);
    const eventId = crypto.randomUUID();
    const answers = await Promise.all([
      webhook(r, "payment.captured", paid(id), { eventId }),
      webhook(r, "payment.captured", paid(id), { eventId }),
      webhook(r, "order.paid", paid(id)),
      settleGuestPayment(r.tenant.id, id),
      settleGuestPayment(r.tenant.id, id),
    ]);
    expect(answers.slice(0, 3)).toEqual([200, 200, 200]);
    await webhook(r, "payment.captured", paid(id), { eventId });
    await recheckGuestPayments();

    const money = await moneyOf(order.id);
    expect(money).toHaveLength(1);
    expect(money[0]).toMatchObject({ kind: "payment", method: "online", amount: "210.00", providerId: id, shiftId: null, receivedBy: null });
    expect(await db.select().from(bills).where(eq(bills.orderId, order.id))).toHaveLength(1);
    expect(await orderNow(order.id)).toMatchObject({ paymentStatus: "paid", status: "pending" });
    await expect(startGuestPayment(r.tenant, order.id)).rejects.toThrow("already paid");
  });

  it("uses one Razorpay order for two open tabs", async () => {
    const r = await connected();
    const order = await place(r);
    const [a, b, c] = await Promise.all([1, 2, 3].map(() => startGuestPayment(r.tenant, order.id)));
    expect(a).toEqual(b);
    expect(b).toEqual(c);
    expect(a).toMatchObject({ paise: 21000, mode: "razorpay" });
  });

  it("takes money the bank only reserved, and finds payments nobody told us about", async () => {
    const r = await connected();
    const order = await place(r);
    const id = await pay(r, order.id, "authorized");
    await recheckGuestPayments();
    expect(await moneyOf(order.id)).toHaveLength(0);
    // Two minutes later the background check looks.
    await recheckGuestPayments(new Date(Date.now() + 3 * 60_000));
    expect(razorpay.payments.get(id)!.status).toBe("captured");
    expect(await orderNow(order.id)).toMatchObject({ paymentStatus: "paid" });
  });

  it("ignores failed payments, other people's payments and wrong signatures", async () => {
    const [r, other] = [await connected(), await connected()];
    const order = await place(r);
    const failed = await pay(r, order.id, "failed");
    expect(await webhook(r, "payment.captured", paid(failed))).toBe(200);
    const id = await pay(r, order.id);
    expect(await webhook(r, "payment.captured", paid(id), { secret: "somebody else's word" })).toBe(400);
    expect(await settleGuestPayment(other.tenant.id, id)).toBeNull();
    expect(await moneyOf(order.id)).toHaveLength(0);
    const strange = await makeRestaurant();
    expect(await webhook(strange, "payment.captured", paid(id))).toBe(404);
    await expect(startGuestPayment(other.tenant, order.id)).rejects.toThrow("not found");
  });

  it("refuses a payment of another amount", async () => {
    const r = await connected();
    const order = await place(r);
    const id = await pay(r, order.id);
    razorpay.payments.get(id)!.amount = 100;
    await expect(settleGuestPayment(r.tenant.id, id)).rejects.toThrow("not the amount");
    // Sending it again would not help, so Razorpay is told to stop; a person sees it under System health.
    const eventId = crypto.randomUUID();
    expect(await webhook(r, "payment.captured", paid(id), { eventId })).toBe(200);
    const [event] = await db.select().from(webhookEvents).where(eq(webhookEvents.eventId, `${r.tenant.id}:${eventId}`));
    expect(event).toMatchObject({ handledAt: null, lastError: expect.stringContaining("not the amount") });
  });

  it("asks Razorpay to send the message again when it cannot be checked now", async () => {
    const r = await connected();
    const order = await place(r);
    const id = await pay(r, order.id);
    const eventId = crypto.randomUUID();
    razorpay.down = true;
    expect(await webhook(r, "payment.captured", paid(id), { eventId })).toBe(500);
    razorpay.down = false;
    expect(await webhook(r, "payment.captured", paid(id), { eventId })).toBe(200);
    expect(await moneyOf(order.id)).toHaveLength(1);
  });

  it("gives money back that came after the order was cancelled or paid at the counter", async () => {
    const r = await connected();
    const cancelled = await place(r);
    const late = await pay(r, cancelled.id);
    await cancelOrder(r.tenant.timezone, r.actor, cancelled.id, "Guest left");
    await Promise.all([settleGuestPayment(r.tenant.id, late), settleGuestPayment(r.tenant.id, late)]);
    expect(await moneyOf(cancelled.id)).toHaveLength(0);
    expect(razorpay.refunds.filter((x) => x.payment_id === late)).toMatchObject([{ amount: 21000 }]);
    expect(await getReturnedPayments(cancelled.id)).toMatchObject([{ status: "returned", amount: "210.00" }]);

    const counter = await place(r);
    const double = await pay(r, counter.id);
    await openTestShift(r.actor);
    await issueBill(r.tenant, r.actor, counter.id);
    await recordPayment(r.actor, counter.id, { method: "cash", amount: 210 });
    await settleGuestPayment(r.tenant.id, double);
    expect((await moneyOf(counter.id)).map((m) => m.method)).toEqual(["cash"]);
    expect(razorpay.refunds.filter((x) => x.payment_id === double)).toHaveLength(1);
  });

  it("keeps trying to give money back, without giving it twice", async () => {
    const r = await connected();
    const order = await place(r);
    const id = await pay(r, order.id);
    await cancelOrder(r.tenant.timezone, r.actor, order.id, "Guest left");
    const realFetch = globalThis.fetch;
    // The refund is made but its answer gets lost.
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      if (url.endsWith("/refund")) razorpay.lose = true;
      return realFetch(url, init);
    });
    await settleGuestPayment(r.tenant.id, id);
    expect(await getReturnedPayments(order.id)).toMatchObject([{ status: "returning" }]);
    vi.stubGlobal("fetch", realFetch);
    await recheckGuestPayments();
    expect(await getReturnedPayments(order.id)).toMatchObject([{ status: "returned" }]);
    expect(razorpay.refunds.filter((x) => x.payment_id === id)).toHaveLength(1);
  });
});

describe("giving an online payment back", () => {
  async function paidOrder() {
    const r = await connected();
    const order = await place(r);
    const providerId = await pay(r, order.id);
    await settleGuestPayment(r.tenant.id, providerId);
    const [payment] = await moneyOf(order.id);
    return { r, order, providerId, payment };
  }
  const refundsOf = (orderId: string) =>
    db.select().from(payments).where(and(eq(payments.orderId, orderId), eq(payments.kind, "refund")));

  it("refunds a part and then the rest, with credit notes and tax", async () => {
    const { r, order, payment } = await paidOrder();
    await refundOnlinePayment(r.actor, order.id, payment.id, { amount: 10.5, reason: "Cold" });
    await expect(refundOnlinePayment(r.actor, order.id, payment.id, { amount: 200, reason: "x" })).rejects.toThrow("from ₹1 to ₹199.50");
    await refundOnlinePayment(r.actor, order.id, payment.id, { amount: 199.5, reason: "Rest" });
    await expect(refundOnlinePayment(r.actor, order.id, payment.id, { amount: 1, reason: "x" })).rejects.toThrow("already refunded");
    const refunds = await refundsOf(order.id);
    expect(refunds).toHaveLength(2);
    expect(refunds.reduce((sum, x) => sum + Number(x.taxAmount), 0)).toBeCloseTo(10);
    expect(new Set(refunds.map((x) => x.creditNoteNumber)).size).toBe(2);
    expect(await orderNow(order.id)).toMatchObject({ paymentStatus: "refunded" });
    await cancelOrder(r.tenant.timezone, r.actor, order.id, "Not cooked");
  });

  it("pays back once when two people press at the same time", async () => {
    const { r, order, payment, providerId } = await paidOrder();
    const press = () => refundOnlinePayment(r.actor, order.id, payment.id, { amount: 50, reason: "Wrong", left: 210 });
    await Promise.allSettled([press(), press(), press()]);
    // A moment later, from a page that still shows the full amount.
    await expect(press()).rejects.toThrow("Somebody just gave money back");
    expect(razorpay.refunds.filter((x) => x.payment_id === providerId)).toHaveLength(1);
    expect(await refundsOf(order.id)).toHaveLength(1);
  });

  it("does not pay twice when the answer got lost and somebody presses again", async () => {
    const { r, order, payment, providerId } = await paidOrder();
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      if (url.endsWith("/refund")) razorpay.lose = true;
      return realFetch(url, init);
    });
    await expect(refundOnlinePayment(r.actor, order.id, payment.id, { amount: 50, reason: "Cold" })).rejects.toThrow("cannot be paid twice");
    vi.stubGlobal("fetch", realFetch);
    // Another amount this time: the first one still has to count.
    await expect(refundOnlinePayment(r.actor, order.id, payment.id, { amount: 180, reason: "Cold" })).rejects.toThrow("₹160.00");
    expect(razorpay.refunds.filter((x) => x.payment_id === providerId)).toMatchObject([{ amount: 5000 }]);
    expect(await refundsOf(order.id)).toMatchObject([{ amount: "50.00", reason: "Cold" }]);
  });

  it("does not pay a part twice when the same form is sent again", async () => {
    const { r, order, payment, providerId } = await paidOrder();
    const form = { amount: 50, reason: "Cold", requestKey: crypto.randomUUID() };
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      if (url.endsWith("/refund")) razorpay.lose = true;
      return realFetch(url, init);
    });
    await expect(refundOnlinePayment(r.actor, order.id, payment.id, form)).rejects.toThrow("cannot be paid twice");
    vi.stubGlobal("fetch", realFetch);
    await refundOnlinePayment(r.actor, order.id, payment.id, form);
    await expect(refundOnlinePayment(r.actor, order.id, payment.id, { ...form, amount: 60 })).rejects.toThrow("first try did work: ₹50.00");
    expect(razorpay.refunds.filter((x) => x.payment_id === providerId)).toHaveLength(1);
    expect(await refundsOf(order.id)).toHaveLength(1);
    // A new form is a new wish.
    await refundOnlinePayment(r.actor, order.id, payment.id, { ...form, requestKey: crypto.randomUUID() });
    expect(await refundsOf(order.id)).toHaveLength(2);
  });

  it("writes down refunds made in the Razorpay dashboard", async () => {
    const { r, order, providerId } = await paidOrder();
    const refund = { id: `rfnd_${providerId}`, payment_id: providerId, amount: 2100, status: "processed", notes: {}, key: "dashboard" };
    razorpay.refunds.push(refund);
    for (let i = 0; i < 2; i++) await webhook(r, "refund.processed", { refund: { entity: refund } });
    expect(await refundsOf(order.id)).toMatchObject([{ amount: "21.00", receivedBy: null }]);
  });

  it("cannot be undone or given back in cash", async () => {
    const { r, order, payment } = await paidOrder();
    await openTestShift(r.actor, "1000");
    await expect(reversePayment(r.actor, order.id, payment.id, "x")).rejects.toThrow("cannot be undone");
    await expect(refundPayment(r.tenant, r.actor, order.id, payment.id, { amount: 10, method: "cash", reason: "x" })).rejects.toThrow("goes back online");
    const other = await makeRestaurant();
    await expect(refundOnlinePayment(other.actor, order.id, payment.id, { amount: 10, reason: "x" })).rejects.toThrow("not found");
  });
});

describe("the restaurant's Razorpay account", () => {
  it("keeps secrets sealed, and an empty field keeps the old one", async () => {
    const r = await connected();
    const before = (await getPaymentAccount(r.tenant.id))!;
    expect(before.keySecret).not.toContain("key-secret");
    await savePaymentAccount(r.actor, { keyId: before.keyId, keySecret: "", webhookSecret: "", enabled: false });
    expect(await guestPaymentMode(r.tenant.id)).toBe("off");
    await expect(savePaymentAccount(r.actor, { keyId: "rzp_test_other1", keySecret: "", webhookSecret: "", enabled: true })).rejects.toThrow("Enter the key secret");
  });

  it("does not save keys that Razorpay refuses", async () => {
    const r = await makeRestaurant();
    vi.stubGlobal("fetch", async () => Response.json({ error: { description: "Authentication failed" } }, { status: 401 }));
    await expect(savePaymentAccount(r.actor, { keyId: "rzp_test_abcdef", keySecret: "x", webhookSecret: "y".repeat(12), enabled: true })).rejects.toThrow("does not accept these keys");
    expect(await db.select().from(paymentAccounts).where(eq(paymentAccounts.tenantId, r.tenant.id))).toEqual([]);
  });

  it("has test payments without an account, but never on the live server", async () => {
    const r = await makeRestaurant();
    const order = await place(r);
    vi.stubEnv("NODE_ENV", "production");
    expect(await guestPaymentMode(r.tenant.id)).toBe("off");
    await expect(payTestPayment(r.tenant, order.id)).rejects.toThrow("not possible");
    vi.unstubAllEnvs();
    await Promise.allSettled([payTestPayment(r.tenant, order.id), payTestPayment(r.tenant, order.id)]);
    expect(await moneyOf(order.id)).toHaveLength(1);
    expect(await db.select().from(onlinePayments).where(eq(onlinePayments.orderId, order.id))).toMatchObject([{ status: "paid" }]);
    const s = await connected();
    await expect(payTestPayment(s.tenant, (await place(s)).id)).rejects.toThrow("switched off");
  });
});
