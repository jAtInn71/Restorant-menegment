import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { memberships, tenants, users } from "@/db/schema";

export async function getTenantsForUser(userId: string) {
  return db
    .select({
      tenant: tenants,
      role: memberships.role,
    })
    .from(memberships)
    .innerJoin(tenants, eq(memberships.tenantId, tenants.id))
    .where(eq(memberships.userId, userId));
}

export async function getMembersForTenant(tenantId: string) {
  return db
    .select({
      membership: memberships,
      user: users,
    })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(eq(memberships.tenantId, tenantId));
}

export async function upsertMembership(
  tenantId: string,
  userId: string,
  role: "owner" | "manager" | "customer",
) {
  const [existing] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(memberships)
      .set({ role })
      .where(eq(memberships.id, existing.id))
      .returning();
    return updated;
  }

  const [created] = await db.insert(memberships).values({ tenantId, userId, role }).returning();
  return created;
}

export async function removeMembership(tenantId: string, userId: string) {
  await db
    .delete(memberships)
    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)));
}
