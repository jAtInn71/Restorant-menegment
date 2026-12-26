import { expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { getServiceDays, getYesterdaySoFar } from "@/db/queries/analytics";
import { getOrderDishes, getOrdersForTenant } from "@/db/queries/orders";
import { getStockDays } from "@/db/queries/stock";
import { getTables } from "@/db/queries/tables";
import { materials, orderItems, orders, stockMovements, tables } from "@/db/schema";
import { orderLabel } from "@/lib/order-label";
import { insertOrder, insertPaidOrder, makeRestaurant } from "./helpers";

const IST = "Asia/Kolkata";
const ago = async (interval: string) =>
  new Date((await db.execute<{ at: string }>(sql`SELECT (now() - ${interval}::interval)::text AS at`)).rows[0].at);

it("gives every day a number, also days without orders, and only for the chosen outlet", async () => {
  const { tenant, outlet } = await makeRestaurant();
  await insertPaidOrder(outlet.id, tenant.id);
  await insertOrder(outlet.id, tenant.id, { status: "cancelled", guestCount: 9 });
  const seated = await insertOrder(outlet.id, tenant.id, { status: "pending", orderType: "dine_in", guestCount: 3 });
  const line = { orderId: seated.id, tenantId: tenant.id, nameSnapshot: "Naan", priceSnapshot: "50", quantity: 1, taxRate: "0" };
  const now = new Date();
  await db.insert(orderItems).values([
    { ...line, createdAt: now, readyAt: new Date(now.getTime() + 20 * 60_000) },
    { ...line, createdAt: now }, // not ready yet, so it has no time to count
  ]);
  const other = await makeRestaurant();
  await insertPaidOrder(other.outlet.id, other.tenant.id);

  const days = await getServiceDays(tenant.id, IST, 7, outlet.id);
  expect(days).toHaveLength(7);
  expect(days[6]).toMatchObject({ orders: 2, guests: 3, received: 100, minutesToReady: 20 });
  expect(days[0]).toMatchObject({ orders: 0, guests: 0, received: 0, minutesToReady: null });
});

it("compares with yesterday only up to this time of day", async () => {
  const { tenant, outlet } = await makeRestaurant();
  const { rows } = await db.execute<{ start: string }>(
    sql`SELECT ((date_trunc('day', now() AT TIME ZONE ${IST}) - interval '1 day') AT TIME ZONE ${IST})::text AS start`,
  );
  await insertPaidOrder(outlet.id, tenant.id, new Date(rows[0].start)); // yesterday, at midnight
  await insertPaidOrder(outlet.id, tenant.id); // now
  // Later yesterday than it is now, unless the day is about to end.
  await insertPaidOrder(outlet.id, tenant.id, await ago("23 hours 59 minutes"));
  expect(await getYesterdaySoFar(tenant.id, IST, outlet.id)).toMatchObject({ orders: 1, received: 100 });
});

it("finds orders by number, whole table name, guest and phone, and takes % literally", async () => {
  const { tenant, outlet } = await makeRestaurant();
  const one = await insertOrder(outlet.id, tenant.id, { tableNumber: "1", guestName: "Asha Rao", guestPhone: "9876543210" });
  const ten = await insertOrder(outlet.id, tenant.id, { tableNumber: "10", guestName: "100% Ravi" });
  const other = await makeRestaurant();
  await insertOrder(other.outlet.id, other.tenant.id, { tableNumber: "1", guestName: "Asha Rao" });
  const find = async (q: string) => (await getOrdersForTenant(tenant.id, { q })).map((o) => o.id);
  expect(await find("table 1")).toEqual([one.id]);
  expect(await find("10")).toContain(ten.id); // an order number can start with 10 too
  expect(await find("asha")).toEqual([one.id]);
  expect(await find("98765")).toContain(one.id);
  expect(await find(`#${ten.id.slice(0, 8).toUpperCase()}`)).toEqual([ten.id]);
  expect(await find("0%")).toEqual([ten.id]);
  expect(await find("_")).toEqual([]);
});

it("names the dishes of an order once each, without voided ones", async () => {
  const { tenant, outlet } = await makeRestaurant();
  const order = await insertOrder(outlet.id, tenant.id);
  const line = { orderId: order.id, tenantId: tenant.id, priceSnapshot: "50", taxRate: "0" };
  await db.insert(orderItems).values({ ...line, nameSnapshot: "Naan", quantity: 2, createdAt: await ago("3 minutes") });
  await db.insert(orderItems).values([
    { ...line, nameSnapshot: "Dal", quantity: 1 },
    { ...line, nameSnapshot: "Naan", quantity: 1 },
    { ...line, nameSnapshot: "Soup", quantity: 1, status: "voided" },
  ]);
  expect((await getOrderDishes([order.id])).get(order.id)).toBe("3 × Naan, Dal");
  expect((await getOrderDishes([])).size).toBe(0);
});

it("adds up stock in and out per day, without price corrections", async () => {
  const { tenant, outlet } = await makeRestaurant();
  const [material] = await db.insert(materials).values({ tenantId: tenant.id, name: "Rice", unit: "kg" }).returning();
  const move = { tenantId: tenant.id, outletId: outlet.id, materialId: material.id };
  await db.insert(stockMovements).values([
    { ...move, kind: "purchase", quantity: "5", value: "500", sourceKey: "a" },
    { ...move, kind: "sale", quantity: "-2", value: "-200", sourceKey: "b" },
    { ...move, kind: "cost", quantity: "0", value: "-30", sourceKey: "c" },
  ]);
  const days = await getStockDays(outlet.id, IST, 7);
  expect(days).toHaveLength(7);
  expect(days[6]).toMatchObject({ in: 500, out: 200 });
});

it("puts Table 2 before Table 10 and never says Table Table", async () => {
  const { tenant, outlet } = await makeRestaurant();
  await db.insert(tables).values(["Table 10", "Table 2"].map((name) => ({ tenantId: tenant.id, outletId: outlet.id, name })));
  const names = (await getTables(tenant.id, outlet.id)).map((t) => t.name);
  expect(names.indexOf("Table 2")).toBeLessThan(names.indexOf("Table 10"));
  const [order] = await db.select().from(orders).where(eq(orders.id, (await insertOrder(outlet.id, tenant.id, { orderType: "dine_in", tableNumber: "Table 2" })).id));
  expect(orderLabel(order)).toBe("Table 2");
  expect(orderLabel({ ...order, tableNumber: "4" })).toBe("Table 4");
});
