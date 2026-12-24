import { and, asc, count, eq, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { invitations, memberships, menuItems, orders, outlets, tables, tenants } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import type { Tx } from "@/db/tx";
import type { StaffRole } from "@/lib/permissions";

/** Most steps are done when the thing itself exists; only a few need a tick of their own. */
export async function getSetup(tenant: { id: string; address: string | null; setupDone: string[] }) {
  const n = async (query: Promise<{ n: number }[]>) => (await query)[0].n > 0;
  const [menu, table, colleague, invited, order, [outlet]] = await Promise.all([
    n(db.select({ n: count() }).from(menuItems).where(eq(menuItems.tenantId, tenant.id))),
    n(db.select({ n: count() }).from(tables).where(eq(tables.tenantId, tenant.id))),
    n(
      db
        .select({ n: count() })
        .from(memberships)
        .where(and(eq(memberships.tenantId, tenant.id), ne(memberships.role, "owner" satisfies StaffRole), ne(memberships.role, "customer"))),
    ),
    n(db.select({ n: count() }).from(invitations).where(and(eq(invitations.tenantId, tenant.id), isNull(invitations.acceptedAt)))),
    n(db.select({ n: count() }).from(orders).where(eq(orders.tenantId, tenant.id))),
    db.select().from(outlets).where(eq(outlets.tenantId, tenant.id)).orderBy(asc(outlets.createdAt)).limit(1),
  ]);
  const done = {
    business: !!tenant.address,
    tax: tenant.setupDone.includes("tax"),
    menu,
    tables: table || tenant.setupDone.includes("tables"),
    team: colleague || invited || tenant.setupDone.includes("team"),
    order,
  };
  return { done, outlet, finished: Object.values(done).every(Boolean) };
}

type Actor = { tenantId: string; userId: string };
const tick = (step: string) => sql`(SELECT jsonb_agg(DISTINCT s) FROM jsonb_array_elements(${tenants.setupDone} || ${JSON.stringify([step])}::jsonb) s)`;

export async function saveBusiness(
  actor: Actor,
  data: { legalName: string; address: string; phone: string; gstin: string; fssaiNumber: string },
) {
  const { legalName, gstin, fssaiNumber, address, phone } = data;
  await db.transaction(async (tx) => {
    await tx
      .update(tenants)
      .set({ legalName: legalName || null, address, phone, updatedAt: new Date() })
      .where(eq(tenants.id, actor.tenantId));
    const [first] = await tx
      .select({ id: outlets.id })
      .from(outlets)
      .where(eq(outlets.tenantId, actor.tenantId))
      .orderBy(asc(outlets.createdAt))
      .limit(1);
    await tx
      .update(outlets)
      .set({ address, phone, gstin: gstin || null, fssaiNumber: fssaiNumber || null, updatedAt: new Date() })
      .where(eq(outlets.id, first.id));
    await logAudit(tx, actor, "setup.business", "Filled in the business details");
  });
}

export async function saveTax(actor: Actor, data: { taxRate: string; pricesIncludeTax: boolean }) {
  await db.transaction(async (tx) => {
    await tx
      .update(tenants)
      .set({ ...data, setupDone: tick("tax"), updatedAt: new Date() })
      .where(eq(tenants.id, actor.tenantId));
    await logAudit(tx, actor, "setup.tax", `Set tax to ${Number((Number(data.taxRate) * 100).toFixed(2))}%`);
  });
}

export const skipStep = (tx: Tx | typeof db, tenantId: string, step: "tables" | "team") =>
  tx.update(tenants).set({ setupDone: tick(step) }).where(eq(tenants.id, tenantId));
