import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { deliveryAreas, memberships, messages, orderItems, orders, outletMembers, outlets, reservations, tables, users } from "@/db/schema";
import { issueBill } from "@/db/queries/billing";
import { assignDriver, dispatchDelivery, finishDelivery, getDeliveries, saveDeliveryArea } from "@/db/queries/deliveries";
import { payTestPayment } from "@/db/queries/guest-payments";
import { sendWaitingMessages } from "@/db/queries/messages";
import { addItems, advanceItems, cancelOrder, createOrder } from "@/db/queries/orders";
import {
  cancelOwnBooking,
  createBooking,
  getBookingSlots,
  giveTable,
  moveBooking,
  saveBookingRules,
} from "@/db/queries/reservations";
import { deleteTable, getTableByToken, renewTableCode } from "@/db/queries/tables";
import { loginWithCode, sendLoginCode } from "@/db/queries/users";
import { businessDate } from "@/db/tx";
import { addDays, clockTime, localTime } from "@/lib/day";
import { calculateTotals } from "@/lib/money";
import { can, staffHome } from "@/lib/permissions";
import { guestCheckoutSchema, loosePhoneSchema } from "@/lib/validation";
import { makeRestaurant, makeUser } from "./helpers";

type Restaurant = Awaited<ReturnType<typeof makeRestaurant>>;
const TZ = "Asia/Kolkata";
const newPhone = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
const textsTo = (phone: string) => db.select().from(messages).where(eq(messages.phone, phone)).orderBy(messages.createdAt);

beforeAll(() => void vi.stubEnv("APP_URL", "http://localhost:3000"));
afterEach(() => void vi.restoreAllMocks());

describe("delivery", () => {
  async function withArea(area: Partial<typeof deliveryAreas.$inferInsert> = {}, tenant = {}) {
    const r = await makeRestaurant(tenant);
    const [row] = await db
      .insert(deliveryAreas)
      .values({ tenantId: r.tenant.id, outletId: r.outlet.id, name: "Near", charge: "40.00", minOrder: "150.00", freeFrom: "500.00", ...area })
      .returning();
    return { r, area: row };
  }
  const deliver = (r: Restaurant, areaId: string, quantity: number, guestPhone = newPhone()) =>
    createOrder(r.tenant, {
      outletId: r.outlet.id, source: "online", orderType: "delivery", delivery: { areaId, address: "12 Lake Road" },
      guestName: "Asha", guestPhone, items: [{ menuItemId: r.dish.id, quantity }],
    });
  async function driverOf(r: Restaurant) {
    const user = await makeUser();
    const [membership] = await db.insert(memberships).values({ userId: user.id, tenantId: r.tenant.id, role: "driver" }).returning();
    await db.insert(outletMembers).values({ membershipId: membership.id, outletId: r.outlet.id });
    return { ...r.actor, userId: user.id };
  }

  it("charges by area, with tax, and nothing above the free amount", async () => {
    const { r, area } = await withArea();
    expect(await deliver(r, area.id, 2)).toMatchObject({ subtotal: "200.00", deliveryCharge: "40.00", tax: "12.00", total: "252.00", deliveryArea: "Near" });
    expect(await deliver(r, area.id, 5)).toMatchObject({ deliveryCharge: "0.00", total: "525.00" });
    await expect(deliver(r, area.id, 1)).rejects.toThrow("smallest order for Near is ₹150.00");
    expect(await db.select().from(orders).where(eq(orders.outletId, r.outlet.id))).toHaveLength(2);
  });

  it("shows guests the same sum before ordering, also with tax inside the price", async () => {
    const { r, area } = await withArea({}, { pricesIncludeTax: true, roundOff: true });
    const order = await deliver(r, area.id, 2);
    const shown = calculateTotals([{ price: "100.00", quantity: 2, taxRate: "0.0500" }], {
      pricesIncludeTax: true, roundOff: true, delivery: { charge: "40.00", taxRate: "0.0500" },
    });
    expect(order.total).toBe("240.00");
    expect(shown.total).toBe(24000);
    expect(Number(order.tax)).toBeCloseTo(shown.tax / 100);
  });

  it("puts the charge on the bill", async () => {
    const { r, area } = await withArea();
    const order = await deliver(r, area.id, 2);
    expect(await issueBill(r.tenant, r.actor, order.id)).toMatchObject({ deliveryCharge: "40.00", total: "252.00" });
  });

  it("refuses an area that is off or belongs to another outlet", async () => {
    const [{ r, area }, other] = [await withArea({ isActive: false }), await withArea()];
    await expect(deliver(r, area.id, 2)).rejects.toThrow("does not deliver");
    await expect(deliver(r, other.area.id, 2)).rejects.toThrow("does not deliver");
    await expect(saveDeliveryArea(r.actor, other.area.id, { name: "Mine", charge: 0, minOrder: 0, freeFrom: null, isActive: true })).rejects.toThrow("not found");
    await expect(saveDeliveryArea(r.actor, null, { name: "near", charge: 0, minOrder: 0, freeFrom: null, isActive: true })).rejects.toThrow("already in the list");
  });

  it("goes from the kitchen to the driver to the guest", async () => {
    const { r, area } = await withArea();
    const phone = newPhone();
    const order = await deliver(r, area.id, 2, phone);
    const [driver, colleague] = [await driverOf(r), await driverOf(r)];
    await assignDriver(r.actor, order.id, driver.userId);
    expect(await getDeliveries(r.outlet.id, driver.userId)).toMatchObject([{ due: "252.00" }]);
    expect(await getDeliveries(r.outlet.id, colleague.userId)).toEqual([]);

    await expect(dispatchDelivery(driver, order.id, true)).rejects.toThrow("kitchen is not finished");
    await advanceItems(r.actor, order.id, "ready");
    await expect(advanceItems(r.actor, order.id, "served")).rejects.toThrow("under Deliveries");
    await expect(finishDelivery(driver, order.id, true)).rejects.toThrow("Send the order off first");
    await expect(dispatchDelivery(colleague, order.id, true)).rejects.toThrow("not found");
    await Promise.all([dispatchDelivery(driver, order.id, true), dispatchDelivery(driver, order.id, true)]);
    await expect(addItems(r.tenant, r.actor, order.id, [{ menuItemId: r.dish.id, quantity: 1 }])).rejects.toThrow("driver has left");
    await finishDelivery(driver, order.id, true);
    // Not paid yet, so it stays on the list until the driver's cash is entered.
    expect(await getDeliveries(r.outlet.id)).toMatchObject([{ order: { status: "ready" }, due: "252.00" }]);
    await payTestPayment(r.tenant, order.id);
    expect(await getDeliveries(r.outlet.id)).toEqual([]);
    expect((await db.select().from(orders).where(eq(orders.id, order.id)))[0]).toMatchObject({ status: "completed", paymentStatus: "paid" });
    expect((await db.select().from(orderItems).where(eq(orderItems.orderId, order.id)))[0].status).toBe("served");
    expect((await textsTo(phone)).map((m) => m.kind)).toEqual(["order_received", "order_on_way"]);
  });

  it("only accepts drivers of this outlet", async () => {
    const { r, area } = await withArea();
    const order = await deliver(r, area.id, 2);
    const stranger = await driverOf(await makeRestaurant());
    await expect(assignDriver(r.actor, order.id, stranger.userId)).rejects.toThrow("does not work at this outlet");
    await expect(assignDriver(r.actor, order.id, r.user.id)).rejects.toThrow("does not work at this outlet");
  });

  it("gives drivers nothing but deliveries", () => {
    expect(staffHome("x", "driver")).toBe("/x/staff/deliveries");
    expect(can("driver", "deliver")).toBe(true);
    for (const permission of ["dispatch", "takeOrders", "adjust", "bookings", "reports", "administer"] as const) {
      expect(can("driver", permission), permission).toBe(false);
    }
  });
});

describe("the QR code of a table", () => {
  it("finds its own table until a new code is made", async () => {
    const [r, other] = [await makeRestaurant(), await makeRestaurant()];
    const token = r.table.qrToken;
    expect((await getTableByToken(r.tenant.id, token))?.table.id).toBe(r.table.id);
    expect(await getTableByToken(other.tenant.id, token)).toBeNull();
    await expect(renewTableCode(other.actor, r.table.id)).rejects.toThrow("not found");
    await renewTableCode(r.actor, r.table.id);
    expect(await getTableByToken(r.tenant.id, token)).toBeNull();
    for (const bad of [undefined, "", "'; --", "x".repeat(32)]) expect(await getTableByToken(r.tenant.id, bad)).toBeNull();
    const [{ qrToken }] = await db.select().from(tables).where(eq(tables.id, r.table.id));
    expect((await getTableByToken(r.tenant.id, qrToken))?.outlet.id).toBe(r.outlet.id);
    await db.update(outlets).set({ isActive: false }).where(eq(outlets.id, r.outlet.id));
    expect(await getTableByToken(r.tenant.id, qrToken)).toBeNull();
  });

  it("never takes the table from what the browser sends", () => {
    const parsed = guestCheckoutSchema.parse({ orderType: "dine_in", tableId: crypto.randomUUID(), outletId: crypto.randomUUID() });
    expect(parsed).toEqual({ orderType: "dine_in", guestName: "", guestPhone: "" });
    expect(guestCheckoutSchema.safeParse({ orderType: "delivery", outletId: crypto.randomUUID(), guestName: "A", guestPhone: "9876543210" }).success).toBe(false);
  });
});

describe("logging in with a phone code", () => {
  const codeFor = async (phone: string) => {
    await sendLoginCode(phone, "Test Diner");
    return (await textsTo(phone)).at(-1)!.params[0];
  };

  it("works once, for a new and for a known guest", async () => {
    const phone = newPhone();
    const code = await codeFor(phone);
    const both = await Promise.all([loginWithCode(phone, code), loginWithCode(phone, code)]);
    const [user] = both.filter(Boolean);
    expect(both.filter(Boolean)).toHaveLength(1);
    expect(user).toMatchObject({ phone, email: null, passwordHash: null });
    expect((await loginWithCode(phone, await codeFor(phone)))?.id).toBe(user!.id);
  });

  it("stops after five wrong tries, and after ten minutes", async () => {
    const phone = newPhone();
    const code = await codeFor(phone);
    const wrong = code === "000000" ? "000001" : "000000";
    for (let i = 0; i < 5; i++) expect(await loginWithCode(phone, wrong)).toBeNull();
    expect(await loginWithCode(phone, code)).toBeNull();
    const old = await codeFor(phone);
    vi.useFakeTimers({ now: Date.now() + 11 * 60_000, toFake: ["Date"] });
    expect(await loginWithCode(phone, old)).toBeNull();
    vi.useRealTimers();
    // A new code replaces the one before.
    const [first, second] = [await codeFor(phone), await codeFor(phone)];
    if (first !== second) expect(await loginWithCode(phone, first)).toBeNull();
    expect(await loginWithCode(phone, second)).not.toBeNull();
  });

  it("never opens an account that has a password, even with the same number", async () => {
    const phone = newPhone();
    const [owner] = await db.insert(users).values({ email: `${crypto.randomUUID()}@example.test`, passwordHash: "x", phone }).returning();
    const guest = await loginWithCode(phone, await codeFor(phone));
    expect(guest!.id).not.toBe(owner.id);
  });

  it("understands numbers as people type them", () => {
    for (const typed of ["98765 43210", "+91 98765-43210", "09876543210", "919876543210"]) expect(loosePhoneSchema.parse(typed)).toBe("9876543210");
    for (const bad of ["12345", "1234567890", "+1 555 0100"]) expect(loosePhoneSchema.safeParse(bad).success).toBe(false);
  });
});

describe("messages to guests", () => {
  it("are sent once, and login codes are not kept", async () => {
    vi.stubEnv("MSG91_AUTH_KEY", "key");
    vi.stubEnv("MSG91_TEMPLATES", "login_code:abc");
    const phone = newPhone();
    const sent: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      sent.push(init.body as string);
      return Response.json({ type: "success", message: "id" });
    });
    await sendLoginCode(phone, "Test Diner");
    await Promise.all([sendWaitingMessages(), sendWaitingMessages()]);
    expect(sent.filter((body) => body.includes(phone))).toHaveLength(1);
    expect(await textsTo(phone)).toMatchObject([{ status: "sent", channel: "sms", params: [] }]);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.stubEnv("APP_URL", "http://localhost:3000");
  });

  it("tell a takeaway guest when to come, and nobody twice", async () => {
    const r = await makeRestaurant();
    const phone = newPhone();
    const order = await createOrder(r.tenant, {
      outletId: r.outlet.id, source: "online", orderType: "takeaway", guestName: "Asha", guestPhone: phone, items: [{ menuItemId: r.dish.id, quantity: 1 }],
    });
    await advanceItems(r.actor, order.id, "ready");
    await advanceItems(r.actor, order.id, "ready");
    expect((await textsTo(phone)).map((m) => m.kind)).toEqual(["order_received", "order_ready"]);
    await cancelOrder(TZ, r.actor, order.id, "Shop closed");
    expect((await textsTo(phone)).at(-1)!.kind).toBe("order_cancelled");
  });

  it("never stop an order when our web address is missing", async () => {
    const r = await makeRestaurant();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "");
    await expect(
      createOrder(r.tenant, { outletId: r.outlet.id, source: "online", orderType: "takeaway", guestName: "A", guestPhone: newPhone(), items: [{ menuItemId: r.dish.id, quantity: 1 }] }),
    ).resolves.toBeDefined();
    vi.unstubAllEnvs();
    vi.stubEnv("APP_URL", "http://localhost:3000");
  });
});

describe("booking a table", () => {
  const day = addDays(businessDate(TZ), 3);
  /** One table for 4 (from the helper) and one for 2. */
  async function bookable() {
    const r = await makeRestaurant();
    await saveBookingRules(r.actor, { takesBookings: true, bookingFrom: "12:00", bookingTo: "21:30", bookingMinutes: 90 });
    const [small] = await db.insert(tables).values({ tenantId: r.tenant.id, outletId: r.outlet.id, name: "T2", capacity: 2 }).returning();
    return { ...r, small };
  }
  type Bookable = Awaited<ReturnType<typeof bookable>>;
  const book = (r: Bookable, time: string, partySize = 2, extra: { guestPhone?: string; requestKey?: string; day?: string } = {}) =>
    createBooking(r.tenant, { outletId: r.outlet.id, guestName: "Asha", guestPhone: newPhone(), partySize, day, time, ...extra }, { customerId: null });
  const now = async (id: string) => (await db.select().from(reservations).where(eq(reservations.id, id)))[0];

  it("reads times on the restaurant's clock, also when the clock changes", () => {
    expect(localTime("2026-12-25", "19:30", TZ).toISOString()).toBe("2026-12-25T14:00:00.000Z");
    expect(clockTime(localTime("2026-12-25", "00:15", TZ), TZ)).toBe("00:15");
    expect(localTime("2026-03-29", "12:00", "Europe/London").toISOString()).toBe("2026-03-29T11:00:00.000Z");
    expect(localTime("2026-03-28", "12:00", "Europe/London").toISOString()).toBe("2026-03-28T12:00:00.000Z");
  });

  it("gives the smallest table that fits, then the bigger one, then the waiting list", async () => {
    const r = await bookable();
    expect(await book(r, "19:00")).toMatchObject({ status: "booked", tableId: r.small.id });
    expect(await book(r, "19:30")).toMatchObject({ status: "booked", tableId: r.table.id });
    expect(await book(r, "20:00")).toMatchObject({ status: "waiting", tableId: null });
    // The table is free again exactly when the first guests' time ends.
    expect(await book(r, "20:30")).toMatchObject({ status: "booked", tableId: r.small.id });
    expect(await book(r, "13:00", 6)).toMatchObject({ status: "waiting" });
    const slots = await getBookingSlots((await db.select().from(outlets).where(eq(outlets.id, r.outlet.id)))[0], TZ, day, 2);
    expect(slots).toHaveLength(20);
    expect(slots.find((s) => s.time === "19:30")!.free).toBe(false);
    expect(slots.find((s) => s.time === "12:00")!.free).toBe(true);
  });

  it("never gives one table to two guests who book at the same moment", async () => {
    const r = await bookable();
    const booked = await Promise.all([1, 2, 3, 4, 5].map(() => book(r, "19:00")));
    expect(booked.filter((b) => b.status === "booked")).toHaveLength(2);
    expect(new Set(booked.filter((b) => b.tableId).map((b) => b.tableId)).size).toBe(2);
  });

  it("counts a double tap once", async () => {
    const r = await bookable();
    const same = { guestPhone: newPhone(), requestKey: crypto.randomUUID() };
    const [a, b] = await Promise.all([book(r, "19:00", 2, same), book(r, "19:00", 2, same)]);
    expect(a.id).toBe(b.id);
    await expect(book(r, "19:30", 2, { guestPhone: same.guestPhone })).rejects.toThrow("already a booking");
  });

  it("refuses times that are over, too far away, not offered, or switched off", async () => {
    const r = await bookable();
    await expect(book(r, "19:00", 2, { day: addDays(day, -10) })).rejects.toThrow("too soon");
    await expect(book(r, "19:00", 2, { day: addDays(day, 90) })).rejects.toThrow("days ahead");
    await expect(book(r, "19:10")).rejects.toThrow("times shown");
    await saveBookingRules(r.actor, { takesBookings: false, bookingFrom: "12:00", bookingTo: "21:30", bookingMinutes: 90 });
    await expect(book(r, "19:00")).rejects.toThrow("does not take bookings");
    // The phone at the counter still works.
    const byPhone = { outletId: r.outlet.id, guestName: "Ravi", guestPhone: newPhone(), partySize: 2, day, time: "19:10" };
    expect(await createBooking(r.tenant, byPhone, { actor: r.actor })).toMatchObject({ status: "booked", source: "staff" });
    const other = await makeRestaurant();
    await expect(createBooking(other.tenant, byPhone, { customerId: null })).rejects.toThrow("not found");
  });

  it("moves the first waiting guest up when somebody cancels, and tells them", async () => {
    const r = await bookable();
    const first = await book(r, "19:00");
    await book(r, "19:00");
    const phone = newPhone();
    const [waiting, later] = [await book(r, "19:30", 2, { guestPhone: phone }), await book(r, "19:30")];
    expect([waiting.status, later.status]).toEqual(["waiting", "waiting"]);
    await expect(cancelOwnBooking((await makeRestaurant()).tenant.id, first.id)).rejects.toThrow("not found");
    await cancelOwnBooking(r.tenant.id, first.id);
    await cancelOwnBooking(r.tenant.id, first.id);
    expect(await now(waiting.id)).toMatchObject({ status: "booked", tableId: r.small.id });
    expect((await now(later.id)).status).toBe("waiting");
    expect((await textsTo(phone)).map((m) => m.kind)).toEqual(["booking_waiting", "booking_confirmed"]);
  });

  it("lets staff choose another table, but not a taken one", async () => {
    const r = await bookable();
    const [a, b] = [await book(r, "19:00"), await book(r, "19:00")];
    await expect(giveTable(r.actor, a.id, b.tableId!)).rejects.toThrow("is booked for Asha");
    const big = await book(r, "13:00", 6);
    await giveTable(r.actor, big.id, r.table.id);
    expect(await now(big.id)).toMatchObject({ status: "booked", tableId: r.table.id });
    const stranger = await makeRestaurant();
    await expect(giveTable(stranger.actor, a.id, stranger.table.id)).rejects.toThrow("not found");
    await expect(giveTable(r.actor, a.id, stranger.table.id)).rejects.toThrow("not found");
  });

  it("follows the guests from arriving to leaving", async () => {
    const r = await bookable();
    const booking = await book(r, "19:00");
    await expect(moveBooking(r.actor, booking.id, "seated")).rejects.toThrow("for later");
    await expect(moveBooking(r.actor, booking.id, "no_show")).rejects.toThrow("not come yet");
    await expect(moveBooking(r.actor, booking.id, "finished")).rejects.toThrow("already changed");
    await db.update(reservations).set({ startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 80 * 60_000) }).where(eq(reservations.id, booking.id));
    await expect(deleteTable(r.actor, r.small.id)).rejects.toThrow("is booked");
    await moveBooking(r.actor, booking.id, "seated");
    expect((await db.select().from(tables).where(and(eq(tables.id, r.small.id))))[0].status).toBe("occupied");
    await expect(cancelOwnBooking(r.tenant.id, booking.id)).rejects.toThrow("no longer be cancelled");
    await moveBooking(r.actor, booking.id, "finished");
    expect((await now(booking.id)).status).toBe("finished");
  });
});
