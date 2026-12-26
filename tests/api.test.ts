import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { apiKeys, plans, subscriptions, tenants } from "@/db/schema";
import { GET } from "@/app/api/v1/[resource]/route";
import { createApiKey, revokeApiKey } from "@/db/queries/api";
import { createOrder } from "@/db/queries/orders";
import { issueBill } from "@/db/queries/billing";
import { makeOutlet, makeRestaurant } from "./helpers";

const call = async (path: string, key?: string) => {
  const url = new URL(`http://localhost/api/v1/${path}`);
  const response = await GET(new Request(url, { headers: { "x-forwarded-for": crypto.randomUUID(), ...(key && { authorization: `Bearer ${key}` }) } }), {
    params: Promise.resolve({ resource: url.pathname.split("/").at(-1)! }),
  });
  return { status: response.status, body: await response.json() };
};
async function setup() {
  const r = await makeRestaurant();
  const key = await createApiKey(r.actor, "Website");
  const [row] = await db.select().from(apiKeys).where(eq(apiKeys.tenantId, r.tenant.id));
  return { ...r, key, row };
}

describe("the API", () => {
  it("only opens with a working key, and never stores the key itself", async () => {
    const r = await setup();
    expect((await call("menu", r.key)).status).toBe(200);
    expect(JSON.stringify(r.row)).not.toContain(r.key);
    expect((await call("menu")).status).toBe(401);
    expect((await call("menu", `resm_${"x".repeat(43)}`)).status).toBe(401);
    await revokeApiKey(r.actor, r.row.id);
    expect((await call("menu", r.key)).status).toBe(401);
  });

  it("closes together with the restaurant", async () => {
    const r = await setup();
    await db.update(tenants).set({ suspendedAt: new Date() }).where(eq(tenants.id, r.tenant.id));
    expect((await call("menu", r.key)).status).toBe(401);
  });

  it("gives orders and bills of the day without personal details", async () => {
    const r = await setup();
    const order = await createOrder(r.tenant, { outletId: r.outlet.id, source: "staff", orderType: "takeaway", guestName: "Asha Secret", guestPhone: "9876543210", items: [{ menuItemId: r.dish.id, quantity: 2 }] });
    const bill = await issueBill(r.tenant, r.actor, order.id);
    const orders = await call("orders", r.key);
    expect(orders.body.data).toMatchObject([{ id: order.id, total: order.total, items: [{ name: r.dish.name, quantity: 2 }] }]);
    const bills = await call("bills", r.key);
    expect(bills.body.data).toMatchObject([{ number: bill.billNumber, total: bill.total }]);
    expect(JSON.stringify([orders.body, bills.body])).not.toMatch(/Asha|98765/);
    expect((await call("orders?day=2020-01-01", r.key)).body.data).toEqual([]);
    expect((await call("orders?day=yesterday", r.key)).status).toBe(400);
  });

  it("stays inside its own restaurant", async () => {
    const [r, other] = [await setup(), await setup()];
    expect((await call(`orders?outlet=${other.outlet.id}`, r.key)).status).toBe(400);
    expect((await call("outlets", r.key)).body.data.map((o: { id: string }) => o.id)).toEqual([r.outlet.id]);
    await expect(revokeApiKey(r.actor, other.row.id)).rejects.toThrow("already stopped");
    await makeOutlet(r.tenant.id, "B");
    expect((await call("orders", r.key)).body.error).toContain("?outlet=");
    expect((await call("guests", r.key)).status).toBe(404);
  });

  it("slows down a program that asks too often", async () => {
    const r = await setup();
    const statuses = (await Promise.all(Array.from({ length: 65 }, () => call("nothing", r.key)))).map((x) => x.status);
    expect(statuses.filter((s) => s === 429)).toHaveLength(5);
  });

  it("gives stock only when the plan has materials", async () => {
    const r = await setup();
    expect((await call("stock", r.key)).status).toBe(200);
    const [plan] = await db.insert(plans).values({ name: "Small", code: crypto.randomUUID(), monthlyPrice: "1", yearlyPrice: "10", modules: [] }).returning();
    await db.update(subscriptions).set({ planId: plan.id }).where(eq(subscriptions.tenantId, r.tenant.id));
    expect((await call("stock", r.key)).status).toBe(403);
  });
});
