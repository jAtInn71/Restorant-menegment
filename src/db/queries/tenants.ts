import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { tenants } from "@/db/schema";

export type NewTenant = {
  slug: string;
  name: string;
  address?: string;
  phone?: string;
  brandColor?: string;
};

export async function createTenant(data: NewTenant) {
  const [created] = await db.insert(tenants).values(data).returning();
  return created;
}

export async function getTenantById(tenantId: string) {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  return tenant ?? null;
}

export async function listAllTenants() {
  return db.select().from(tenants).orderBy(desc(tenants.createdAt));
}

export async function setTenantActive(tenantId: string, isActive: boolean) {
  const [updated] = await db
    .update(tenants)
    .set({ isActive, updatedAt: new Date() })
    .where(eq(tenants.id, tenantId))
    .returning();
  return updated ?? null;
}
