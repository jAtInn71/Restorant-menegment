import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { kitchenTickets, memberships, orderItems, orders } from "@/db/schema";
import { makeRestaurant, makeUser } from "./helpers";

const who = vi.hoisted(() => ({ userId: undefined as string | undefined }));
vi.mock("@/lib/auth", () => ({ auth: async () => (who.userId ? { user: { id: who.userId } } : null) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const { POST } = await import("@/app/[tenantSlug]/staff/offline/orders/route");
const { keepOrder, parseOrders, readRaw, sendWaiting } = await import("@/lib/waiting-orders");

async function setup() {
  const r = await makeRestaurant();
  await db.insert(memberships).values({ tenantId: r.tenant.id, userId: r.user.id, role: "owner" });
  who.userId = r.user.id;
  const waiting = (more = {}) => ({
    key: crypto.randomUUID(), outletId: r.outlet.id, order: { orderType: "dine_in", tableId: r.table.id }, guest: { guestCount: 2 },
    lines: [{ menuItemId: r.dish.id, quantity: 1, modifierIds: [] }], ...more,
  });
  const post = async (body: unknown, type = "application/json") => {
    const response = await POST(new Request("http://localhost/", { method: "POST", headers: { "content-type": type }, body: JSON.stringify(body) }), {
      params: Promise.resolve({ tenantSlug: r.tenant.slug }),
    });
    return { status: response.status, body: response.status === 415 ? null : await response.json() };
  };
  const items = async () => (await db.select().from(orderItems).where(eq(orderItems.tenantId, r.tenant.id))).reduce((sum, i) => sum + i.quantity, 0);
  return { ...r, waiting, post, items };
}

describe("orders that waited for a connection", () => {
  it("arrive once, however often they are sent", async () => {
    const r = await setup();
    const order = r.waiting();
    const first = await r.post(order);
    expect(first).toMatchObject({ status: 200 });
    expect((await r.post(order)).body.orderId).toBe(first.body.orderId);
    await Promise.allSettled([r.post(order), r.post(order)]);
    expect(await r.items()).toBe(1);
  });

  it("join the open order of their table", async () => {
    const r = await setup();
    const first = await r.post(r.waiting());
    const more = r.waiting();
    expect((await r.post(more)).body.orderId).toBe(first.body.orderId);
    await r.post(more);
    expect(await r.items()).toBe(2);
    expect(await db.select().from(kitchenTickets).where(eq(kitchenTickets.orderId, first.body.orderId))).toHaveLength(2);
    const added = r.waiting({ order: { orderId: first.body.orderId } });
    expect((await r.post(added)).body.orderId).toBe(first.body.orderId);
    expect(await db.select().from(orders).where(eq(orders.tenantId, r.tenant.id))).toHaveLength(1);
  });

  it("say what is wrong when they cannot be taken", async () => {
    const r = await setup();
    expect(await r.post(r.waiting({ lines: [{ menuItemId: crypto.randomUUID(), quantity: 1 }] }))).toMatchObject({ status: 422, body: { error: expect.stringContaining("no longer available") } });
    expect((await r.post({ nonsense: 1 })).status).toBe(422);
    expect((await r.post(r.waiting(), "text/plain")).status).toBe(415);
  });

  it("are only taken from the restaurant's own staff", async () => {
    const r = await setup();
    who.userId = undefined;
    await expect(r.post(r.waiting())).rejects.toThrow("NEXT_REDIRECT");
    who.userId = (await makeUser()).id;
    await expect(r.post(r.waiting())).rejects.toThrow("NEXT_REDIRECT");
    const other = await setup();
    expect((await other.post(other.waiting({ outletId: r.outlet.id }))).status).toBe(422);
  });
});

describe("the list on the device", () => {
  const slug = "place";
  const order = (key: string) => ({ tenantSlug: slug, outletId: "o", label: "Takeaway", order: { orderType: "takeaway" as const }, key, guest: {}, lines: [], summary: "1 × Tea" });
  const reply = (status: number, body = {}) => Object.assign(Response.json(body, { status }));
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    vi.stubGlobal("window", new EventTarget());
  });
  afterEach(() => vi.unstubAllGlobals());
  const keys = () => parseOrders(readRaw(slug)).map((o) => [o.key, o.problem]);

  it("keeps orders until the server really has them", async () => {
    keepOrder(order("a"));
    keepOrder(order("b"));
    keepOrder(order("b"));
    const answers = [() => Promise.reject(new TypeError("offline"))];
    vi.stubGlobal("fetch", vi.fn(() => answers.shift()!()));
    expect(await sendWaiting(slug)).toEqual({ sent: 0, stopped: "offline" });
    expect(keys()).toEqual([["a", undefined], ["b", undefined]]);
    vi.stubGlobal("fetch", vi.fn(async () => reply(500)));
    expect(await sendWaiting(slug)).toEqual({ sent: 0, stopped: "offline" });
    const next = [reply(200, { orderId: "1" }), reply(422, { error: "Sold out" })];
    vi.stubGlobal("fetch", vi.fn(async () => next.shift()));
    expect(await sendWaiting(slug)).toEqual({ sent: 1 });
    expect(keys()).toEqual([["b", "Sold out"]]);
    expect(await sendWaiting(slug)).toEqual({ sent: 0 });
  });

  it("asks for a login instead of losing orders, and says when it cannot keep them", async () => {
    keepOrder(order("a"));
    vi.stubGlobal("fetch", vi.fn(async () => ({ type: "opaqueredirect", ok: false, status: 0 })));
    expect(await sendWaiting(slug)).toEqual({ sent: 0, stopped: "login" });
    expect(keys()).toHaveLength(1);
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => { throw new Error("full"); } });
    expect(keepOrder(order("c"))).toBe(false);
  });
});
