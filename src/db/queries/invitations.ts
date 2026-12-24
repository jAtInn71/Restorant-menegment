import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { invitations, memberships, tenants, users } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { setStaffAccess } from "@/db/queries/memberships";
import { AppError } from "@/lib/errors";
import { requireRoom } from "@/db/queries/subscriptions";
import { isStaffRole, ROLE_LABELS, type StaffRole } from "@/lib/permissions";
import { hashToken, newToken } from "@/lib/two-step";

const VALID_DAYS = 7;

/** Returns the secret for the invite link. It cannot be read again later. */
export async function createInvitation(
  actor: { tenantId: string; userId: string },
  input: { email: string; role: StaffRole; outletIds: string[] },
) {
  const token = newToken();
  await db.transaction(async (tx) => {
    const [member] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.tenantId, actor.tenantId), eq(users.email, input.email)));
    if (isStaffRole(member?.role)) throw new AppError("This person is already on the team. Change their role below");

    // Inviting again replaces the old link.
    await tx
      .delete(invitations)
      .where(
        and(
          eq(invitations.tenantId, actor.tenantId),
          eq(invitations.email, input.email),
          isNull(invitations.acceptedAt),
        ),
      );
    await requireRoom(tx, actor.tenantId, "staff", { countInvited: true });
    await tx.insert(invitations).values({
      ...input,
      tenantId: actor.tenantId,
      invitedBy: actor.userId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + VALID_DAYS * 24 * 60 * 60 * 1000),
    });
    await logAudit(tx, actor, "team.invite", `Invited ${input.email} as ${ROLE_LABELS[input.role]}`);
  });
  return token;
}

export async function getOpenInvitations(tenantId: string) {
  return db
    .select()
    .from(invitations)
    .where(and(eq(invitations.tenantId, tenantId), isNull(invitations.acceptedAt)))
    .orderBy(asc(invitations.createdAt));
}

export async function deleteInvitation(tenantId: string, invitationId: string) {
  await db
    .delete(invitations)
    .where(
      and(eq(invitations.id, invitationId), eq(invitations.tenantId, tenantId), isNull(invitations.acceptedAt)),
    );
}

export async function findInvitation(token: string) {
  const [row] = await db
    .select({ invitation: invitations, tenant: { name: tenants.name, slug: tenants.slug } })
    .from(invitations)
    .innerJoin(tenants, eq(tenants.id, invitations.tenantId))
    .where(and(eq(invitations.tokenHash, hashToken(token)), isNull(invitations.acceptedAt), isNull(tenants.suspendedAt), isNull(tenants.closedAt)));
  return row && row.invitation.expiresAt > new Date() ? row : null;
}

export async function acceptInvitation(token: string, userId: string) {
  return db.transaction(async (tx) => {
    const [invitation] = await tx
      .select()
      .from(invitations)
      .where(and(eq(invitations.tokenHash, hashToken(token)), isNull(invitations.acceptedAt)))
      .for("update");
    if (!invitation || invitation.expiresAt <= new Date()) throw new AppError("This invitation is no longer valid");
    const [user] = await tx.select().from(users).where(eq(users.id, userId));
    if (user?.email !== invitation.email) throw new AppError("This invitation is for a different email address");

    await requireRoom(tx, invitation.tenantId, "staff");
    await setStaffAccess(tx, invitation.tenantId, userId, invitation);
    await tx.update(invitations).set({ acceptedAt: new Date() }).where(eq(invitations.id, invitation.id));
    await logAudit(
      tx,
      { tenantId: invitation.tenantId, userId },
      "team.join",
      `${user.email} joined as ${ROLE_LABELS[invitation.role]}`,
    );
    return invitation;
  });
}
