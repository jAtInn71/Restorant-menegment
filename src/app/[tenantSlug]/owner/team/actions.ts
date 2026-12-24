"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { logAudit } from "@/db/queries/audit";
import { queueEmail } from "@/db/queries/emails";
import { createInvitation, deleteInvitation } from "@/db/queries/invitations";
import { getMembersForTenant, removeMembership, setStaffAccess } from "@/db/queries/memberships";
import { AppError } from "@/lib/errors";
import type { FormActionState } from "@/lib/action-state";
import { siteUrl } from "@/lib/mail";
import { ROLE_LABELS } from "@/lib/permissions";
import { runAction } from "@/lib/run-action";
import { requireChange } from "@/lib/tenant-context";
import { flattenZodErrors, inviteSchema, staffAccessSchema } from "@/lib/validation";

export type InviteState = (NonNullable<FormActionState> & { path?: string; email?: string }) | undefined;

const accessFrom = (formData: FormData) => ({
  role: formData.get("role"),
  outletIds: formData.getAll("outletIds"),
});

/** Only people already on this team can be changed here; anyone else must accept an invitation. */
async function memberEmail(tenantId: string, memberId: string) {
  const member = (await getMembersForTenant(tenantId)).find((m) => m.user.id === memberId);
  if (!member) throw new AppError("This person is not on your team");
  return member.user.email;
}

/** Mails the invite link, and returns it too, for people who would rather get it by phone. */
export async function inviteMember(
  tenantSlug: string,
  _prev: InviteState,
  formData: FormData,
): Promise<InviteState> {
  const parsed = inviteSchema.safeParse({ ...accessFrom(formData), email: formData.get("email") });
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  let token = "";
  const result = await runAction(async () => {
    const { tenant, userId } = await requireChange(tenantSlug, "administer");
    token = await createInvitation({ tenantId: tenant.id, userId }, parsed.data);
    await queueEmail(db, {
      to: parsed.data.email,
      subject: `You are invited to work at ${tenant.name}`,
      body: `${tenant.name} invites you as ${ROLE_LABELS[parsed.data.role]}.\n\nOpen this link to join. It works once, for 7 days:\n${siteUrl(`/invite/${token}`)}`,
    });
  });
  if (result.error) return result;
  revalidatePath(`/${tenantSlug}/owner/team`);
  return { ok: true, path: `/invite/${token}`, email: parsed.data.email };
}

export async function cancelInvite(tenantSlug: string, invitationId: string): Promise<FormActionState> {
  return runAction(async () => {
    const { tenant } = await requireChange(tenantSlug, "administer", { whenUnpaid: true });
    await deleteInvitation(tenant.id, invitationId);
    revalidatePath(`/${tenantSlug}/owner/team`);
  });
}

export async function changeAccess(
  tenantSlug: string,
  memberId: string,
  _prev: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  const parsed = staffAccessSchema.safeParse(accessFrom(formData));
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  return runAction(async () => {
    const { tenant, userId } = await requireChange(tenantSlug, "administer");
    const email = await memberEmail(tenant.id, memberId);
    await db.transaction(async (tx) => {
      await setStaffAccess(tx, tenant.id, memberId, parsed.data);
      await logAudit(
        tx,
        { tenantId: tenant.id, userId },
        "team.change",
        `Changed ${email} to ${ROLE_LABELS[parsed.data.role]}`,
      );
    });
    revalidatePath(`/${tenantSlug}`, "layout");
  });
}

export async function removeMember(tenantSlug: string, memberId: string): Promise<FormActionState> {
  return runAction(async () => {
    const { tenant, userId } = await requireChange(tenantSlug, "administer", { whenUnpaid: true });
    const email = await memberEmail(tenant.id, memberId);
    await db.transaction(async (tx) => {
      await removeMembership(tx, tenant.id, memberId);
      await logAudit(tx, { tenantId: tenant.id, userId }, "team.remove", `Removed ${email} from the team`);
    });
    revalidatePath(`/${tenantSlug}`, "layout");
  });
}
