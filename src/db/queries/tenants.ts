import { eq } from "drizzle-orm";
import { db } from "@/db";
import { memberships, outlets, tenants } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { logPlatform } from "@/db/queries/platform";
import { startTrial } from "@/db/queries/subscriptions";

export type NewTenant = { slug: string; name: string; phone: string; state: string; planId: string };

/** A restaurant always starts with one outlet, its owner and a free trial. */
export async function createTenant({ slug, name, phone, state, planId }: NewTenant, owner: { id: string; email: string }) {
  return db.transaction(async (tx) => {
    const [created] = await tx.insert(tenants).values({ slug, name, phone }).returning();
    await tx.insert(outlets).values({ tenantId: created.id, name: "Main outlet", phone, billPrefix: "A" });
    await tx.insert(memberships).values({ tenantId: created.id, userId: owner.id, role: "owner" });
    await startTrial(tx, created.id, planId, { name, email: owner.email, state });
    await logPlatform(tx, { userId: owner.id, tenantId: created.id, action: "restaurant.signup", summary: `${name} signed up` });
    return created;
  });
}

export async function getTenantById(tenantId: string) {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  return tenant ?? null;
}

export type TenantSettings = {
  name: string;
  address: string | null;
  phone: string | null;
  brandColor: string;
  taxRate: string;
  timezone: string;
  legalName: string | null;
  billFooter: string | null;
  cashierDiscountLimit: number;
  managerPurchaseLimit: string;
  pricesIncludeTax: boolean;
  roundOff: boolean;
};

export async function updateTenantSettings(tenantId: string, data: TenantSettings, userId: string) {
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(tenants)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(tenants.id, tenantId))
      .returning();
    await logAudit(tx, { tenantId, userId }, "settings.update", "Changed the restaurant settings");
    return updated;
  });
}
