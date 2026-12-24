import { expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { getDailyRevenue, getTenantSummary, getTopSellingDishes } from "@/db/queries/analytics";
import { payments } from "@/db/schema";
import { issueBill, recordPayment } from "@/db/queries/billing";
import { createOrder } from "@/db/queries/orders";
import { insertOrder, insertPaidOrder, makeOutlet, makeRestaurant, openTestShift } from "./helpers";

const IST = "Asia/Kolkata";
/** `minutes` after midnight, `daysAgo` days back, on the India calendar. */
async function indiaTime(daysAgo: number, minutes: number) {
  const { rows } = await db.execute<{ at: string; day: string }>(sql`
    SELECT to_char(d, 'YYYY-MM-DD') AS day, ((d + make_interval(mins => ${minutes}::int)) AT TIME ZONE ${IST})::text AS at
    FROM (SELECT date_trunc('day', now() AT TIME ZONE ${IST}) - make_interval(days => ${daysAgo}::int) AS d) x`);
  return { day: rows[0].day, at: new Date(rows[0].at) };
}

it("counts a 1 am sale on that day in India, not the day before", async () => {
  const { tenant, outlet } = await makeRestaurant();
  const { day, at } = await indiaTime(2, 60);
  await insertPaidOrder(outlet.id, tenant.id, at);
  expect(at.toISOString().slice(0, 10)).not.toBe(day); // still the previous day in UTC
  expect(await getDailyRevenue(tenant.id, IST, 7)).toEqual([{ day, orderCount: 1, revenue: 100 }]);
});

it("includes exactly the requested number of days", async () => {
  const { tenant, outlet } = await makeRestaurant();
  for (const [daysAgo, minutes] of [[6, 0], [7, 1439]]) {
    await insertPaidOrder(outlet.id, tenant.id, (await indiaTime(daysAgo, minutes)).at);
  }
  expect(await getDailyRevenue(tenant.id, IST, 7)).toHaveLength(1);
});

it("counts only money received as revenue", async () => {
  const { tenant, outlet } = await makeRestaurant();
  await insertPaidOrder(outlet.id, tenant.id);
  await insertOrder(outlet.id, tenant.id, { status: "completed" });
  await insertOrder(outlet.id, tenant.id, { status: "cancelled" });
  const partly = await insertOrder(outlet.id, tenant.id, { status: "ready", paymentStatus: "partial" });
  const money = { tenantId: tenant.id, outletId: outlet.id, orderId: partly.id, method: "upi" as const };
  await db.insert(payments).values([
    { ...money, amount: "50" },
    { ...money, amount: "20", kind: "reversal" },
  ]);
  const other = await makeRestaurant();
  await insertPaidOrder(other.outlet.id, other.tenant.id);

  expect(await getTenantSummary(tenant.id)).toEqual({
    totalOrders: 3,
    totalRevenue: 130,
    unpaidTotal: 170,
    pendingOrders: 0,
  });
  const branch = await makeOutlet(tenant.id, "B");
  expect(await getTenantSummary(tenant.id, { outletId: branch.id })).toMatchObject({ totalOrders: 0, totalRevenue: 0 });
  expect((await getDailyRevenue(tenant.id, IST))[0]).toMatchObject({ orderCount: 2, revenue: 130 });
});

it("limits today's summary to today, but keeps older open orders visible", async () => {
  const { tenant, outlet } = await makeRestaurant();
  await insertPaidOrder(outlet.id, tenant.id, (await indiaTime(0, 0)).at);
  await insertOrder(outlet.id, tenant.id, { createdAt: (await indiaTime(1, 1439)).at });
  expect(await getTenantSummary(tenant.id, { todayIn: IST })).toEqual({
    totalOrders: 1,
    totalRevenue: 100,
    unpaidTotal: 0,
    pendingOrders: 1,
  });
});

it("ranks top dishes by paid sales", async () => {
  const { tenant, outlet, dish, actor } = await makeRestaurant();
  await openTestShift(actor);
  const place = (quantity: number) =>
    createOrder(tenant, { outletId: outlet.id, source: "staff", orderType: "takeaway", items: [{ menuItemId: dish.id, quantity }] });
  const { id } = await place(2);
  await issueBill(tenant, actor, id);
  await recordPayment(actor, id, { method: "cash", amount: 210 });
  await place(5);
  expect(await getTopSellingDishes(tenant.id)).toEqual([
    { menuItemId: dish.id, name: "Dish", unitsSold: 2, revenue: 200 },
  ]);
});
