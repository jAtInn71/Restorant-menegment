import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { apiKeys, bills, menuCategories, orderItems, orders, tenants, users } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { getMenuItems } from "@/db/queries/menu";
import { getStock, stockPeriod } from "@/db/queries/stock";
import { AppError } from "@/lib/errors";
import { hashToken } from "@/lib/two-step";

const MAX_KEYS = 10;

/** The key itself is only ever returned here. */
export async function createApiKey(actor: { tenantId: string; userId: string }, name: string) {
  return db.transaction(async (tx) => {
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, actor.tenantId)).for("update");
    const active = await tx.$count(apiKeys, and(eq(apiKeys.tenantId, actor.tenantId), isNull(apiKeys.revokedAt)));
    if (active >= MAX_KEYS) throw new AppError(`At most ${MAX_KEYS} keys can be in use. Stop an old one first`);
    const key = `resm_${randomBytes(32).toString("base64url")}`;
    await tx.insert(apiKeys).values({ tenantId: actor.tenantId, name, keyHash: hashToken(key), hint: key.slice(0, 9), createdBy: actor.userId });
    await logAudit(tx, actor, "api.key", `Made an API key: ${name}`);
    return key;
  });
}

export async function revokeApiKey(actor: { tenantId: string; userId: string }, keyId: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiKeys.id, keyId), eq(apiKeys.tenantId, actor.tenantId), isNull(apiKeys.revokedAt)))
      .returning();
    if (!row) throw new AppError("This key was already stopped");
    await logAudit(tx, actor, "api.key_stop", `Stopped the API key ${row.name}`);
  });
}

export const getApiKeys = (tenantId: string) =>
  db
    .select({ key: apiKeys, createdBy: users.name })
    .from(apiKeys)
    .leftJoin(users, eq(users.id, apiKeys.createdBy))
    .where(eq(apiKeys.tenantId, tenantId))
    .orderBy(sql`${apiKeys.revokedAt} IS NOT NULL`, desc(apiKeys.createdAt));

/** Who a key belongs to; null for anything unknown, stopped, or of a restaurant that is suspended or closed. */
export async function findApiKey(key: string) {
  const [row] = await db
    .select({ key: apiKeys, tenant: tenants })
    .from(apiKeys)
    .innerJoin(tenants, eq(tenants.id, apiKeys.tenantId))
    .where(and(eq(apiKeys.keyHash, hashToken(key)), isNull(apiKeys.revokedAt), isNull(tenants.suspendedAt), isNull(tenants.closedAt)));
  if (!row) return null;
  await db
    .update(apiKeys)
    .set({ lastUsedAt: new Date() })
    .where(and(eq(apiKeys.id, row.key.id), sql`(${apiKeys.lastUsedAt} IS NULL OR ${apiKeys.lastUsedAt} < now() - interval '1 minute')`));
  return row;
}

// ============ What other programs can read ============
// Field names here are a promise to programs we do not know. Add fields, never rename them.
// Names, phone numbers and addresses of guests are left out on purpose.

export async function apiMenu(tenantId: string) {
  const [categories, items] = await Promise.all([
    db.select().from(menuCategories).where(eq(menuCategories.tenantId, tenantId)).orderBy(asc(menuCategories.sortOrder)),
    getMenuItems(tenantId),
  ]);
  return items.map((i) => ({
    id: i.id,
    name: i.name,
    description: i.description,
    category: categories.find((c) => c.id === i.categoryId)?.name ?? null,
    price: i.price,
    vegetarian: i.isVeg,
    available: i.isAvailable,
    sizes: i.variants.map((v) => ({ id: v.id, name: v.name, price: v.price })),
    addOns: i.groups.map((g) => ({ name: g.name, options: g.options.map((o) => ({ id: o.id, name: o.name, price: o.price })) })),
  }));
}

export async function apiOrders(outletId: string, timeZone: string, day: string) {
  const { start, end } = stockPeriod(timeZone, day, day);
  const rows = await db
    .select()
    .from(orders)
    .where(and(eq(orders.outletId, outletId), gte(orders.createdAt, start), lt(orders.createdAt, end)))
    .orderBy(asc(orders.createdAt));
  const items = await db
    .select({ item: orderItems })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(and(eq(orders.outletId, outletId), gte(orders.createdAt, start), lt(orders.createdAt, end)));
  const byOrder = Map.groupBy(items, (i) => i.item.orderId);
  return rows.map((o) => ({
    id: o.id,
    createdAt: o.createdAt.toISOString(),
    type: o.orderType,
    source: o.source,
    table: o.tableNumber,
    status: o.status,
    paymentStatus: o.paymentStatus,
    subtotal: o.subtotal,
    discount: o.discount,
    deliveryCharge: o.deliveryCharge,
    tax: o.tax,
    total: o.total,
    items: (byOrder.get(o.id) ?? []).map(({ item: i }) => ({
      menuItemId: i.menuItemId,
      name: i.nameSnapshot,
      quantity: i.quantity,
      price: i.priceSnapshot,
      addOns: i.modifiers.map((m) => m.name),
      status: i.status,
    })),
  }));
}

export async function apiBills(outletId: string, timeZone: string, day: string) {
  const { start, end } = stockPeriod(timeZone, day, day);
  const rows = await db
    .select()
    .from(bills)
    .where(and(eq(bills.outletId, outletId), gte(bills.issuedAt, start), lt(bills.issuedAt, end)))
    .orderBy(asc(bills.issuedAt));
  return rows.map((b) => ({
    id: b.id,
    orderId: b.orderId,
    number: b.billNumber,
    issuedAt: b.issuedAt.toISOString(),
    discount: b.discount,
    deliveryCharge: b.deliveryCharge,
    taxable: b.taxable,
    taxes: b.taxLines,
    tax: b.tax,
    roundOff: b.roundOff,
    total: b.total,
    cancelledAt: b.voidedAt?.toISOString() ?? null,
    creditNote: b.creditNoteNumber,
  }));
}

export async function apiStock(tenantId: string, outletId: string) {
  return (await getStock(tenantId, outletId))
    .filter((m) => m.isActive)
    .map((m) => ({ id: m.id, name: m.name, code: m.code, category: m.category, unit: m.unit, quantity: m.quantity, value: m.value, warnAt: m.minStock, state: m.state }));
}
