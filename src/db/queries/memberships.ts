import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { memberships, outletMembers, outlets, tenants, users } from "@/db/schema";
import type { Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { isStaffRole, reachesAllOutlets, type StaffRole } from "@/lib/permissions";

export class LastOwnerError extends AppError {
  constructor() {
    super("A restaurant must always have at least one owner");
  }
}

/**
 * Locks the tenant row so concurrent team changes run one at a time; otherwise
 * two owners removing each other at once could leave none.
 */
async function assertNotLastOwner(tx: Tx, tenantId: string, userId: string) {
  await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, tenantId)).for("update");
  const owners = await tx
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.role, "owner")));
  if (owners.length === 1 && owners[0].userId === userId) throw new LastOwnerError();
}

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

export async function isOnTeam(tenantId: string, userId: string, role?: StaffRole) {
  const [member] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)));
  return role ? member?.role === role : isStaffRole(member?.role);
}

export async function getMembersForTenant(tenantId: string) {
  const members = await db
    .select({ membership: memberships, user: { id: users.id, name: users.name, email: users.email } })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(eq(memberships.tenantId, tenantId))
    .orderBy(asc(memberships.createdAt));
  const access = await db
    .select({ membershipId: outletMembers.membershipId, outletId: outletMembers.outletId })
    .from(outletMembers)
    .innerJoin(memberships, eq(memberships.id, outletMembers.membershipId))
    .where(eq(memberships.tenantId, tenantId));
  return members.map((m) => ({
    ...m,
    outletIds: access.filter((a) => a.membershipId === m.membership.id).map((a) => a.outletId),
  }));
}

export async function setStaffAccess(
  tx: Tx,
  tenantId: string,
  userId: string,
  access: { role: StaffRole; outletIds: string[] },
) {
  if (access.role !== "owner") await assertNotLastOwner(tx, tenantId, userId);
  const [membership] = await tx
    .insert(memberships)
    .values({ tenantId, userId, role: access.role })
    .onConflictDoUpdate({ target: [memberships.userId, memberships.tenantId], set: { role: access.role } })
    .returning();

  await tx.delete(outletMembers).where(eq(outletMembers.membershipId, membership.id));
  if (!reachesAllOutlets(access.role)) {
    // Only this restaurant's outlets, whatever ids were sent.
    const own = await tx
      .select({ id: outlets.id })
      .from(outlets)
      .where(and(eq(outlets.tenantId, tenantId), inArray(outlets.id, access.outletIds)));
    if (own.length === 0) throw new AppError("Choose at least one outlet");
    await tx.insert(outletMembers).values(own.map((o) => ({ membershipId: membership.id, outletId: o.id })));
  }
  return membership;
}

export async function removeMembership(tx: Tx, tenantId: string, userId: string) {
  await assertNotLastOwner(tx, tenantId, userId);
  await tx.delete(memberships).where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)));
}
