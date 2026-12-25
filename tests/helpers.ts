import { eq } from "drizzle-orm";
import { db } from "@/db";
import { cashShifts, menuItems, orders, outlets, payments, plans, subscriptions, tables, tenants, users } from "@/db/schema";
import type { Actor } from "@/db/tx";

/** Each test makes its own restaurant, so test files can run side by side. */
export async function makeTenant(values: Partial<typeof tenants.$inferInsert> = {}) {
  const [tenant] = await db
    .insert(tenants)
    .values({ slug: `t-${crypto.randomUUID()}`, name: "Test Diner", ...values })
    .returning();
  // Free of charge and without limits, unless a test is about exactly that.
  const [plan] = await db.select().from(plans).where(eq(plans.code, "business"));
  await db.insert(subscriptions).values({ tenantId: tenant.id, planId: plan.id, trialEndsOn: "2026-01-01", isFree: true });
  return tenant;
}

export async function makeOutlet(tenantId: string, billPrefix = "A") {
  const [outlet] = await db.insert(outlets).values({ tenantId, name: `Outlet ${billPrefix}`, billPrefix }).returning();
  return outlet;
}

export async function makeUser() {
  const [user] = await db
    .insert(users)
    .values({ email: `${crypto.randomUUID()}@example.test` })
    .returning();
  return { ...user, email: user.email! };
}

export async function makeDish(tenantId: string, price = "100.00", values: Partial<typeof menuItems.$inferInsert> = {}) {
  const [dish] = await db.insert(menuItems).values({ tenantId, name: "Dish", price, ...values }).returning();
  return dish;
}

/** A restaurant with one outlet, a staff member, a ₹100 dish and a table. */
export async function makeRestaurant(values: Partial<typeof tenants.$inferInsert> = {}) {
  const tenant = await makeTenant({ taxRate: "0.0500", ...values });
  const [outlet, user, dish] = [await makeOutlet(tenant.id), await makeUser(), await makeDish(tenant.id)];
  const [table] = await db
    .insert(tables)
    .values({ tenantId: tenant.id, outletId: outlet.id, name: "T1", capacity: 4 })
    .returning();
  const actor: Actor = { tenantId: tenant.id, outletId: outlet.id, userId: user.id };
  return { tenant, outlet, user, dish, table, actor };
}

export async function insertOrder(outletId: string, tenantId: string, values: Partial<typeof orders.$inferInsert> = {}) {
  const [order] = await db
    .insert(orders)
    .values({ tenantId, outletId, subtotal: "100.00", tax: "0.00", total: "100.00", ...values })
    .returning();
  return order;
}

export async function insertPaidOrder(outletId: string, tenantId: string, at?: Date) {
  const order = await insertOrder(outletId, tenantId, { status: "completed", paymentStatus: "paid", createdAt: at });
  await db
    .insert(payments)
    .values({ tenantId, outletId, orderId: order.id, method: "cash", amount: order.total, createdAt: at });
  return order;
}

export async function openTestShift(actor: Actor, openingCash = "0") {
  const [shift] = await db
    .insert(cashShifts)
    .values({ tenantId: actor.tenantId, outletId: actor.outletId, openedBy: actor.userId, openingCash })
    .returning();
  return shift;
}
