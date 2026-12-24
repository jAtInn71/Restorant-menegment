"use server";

import { revalidatePath } from "next/cache";
import { requireTenantRole } from "@/lib/tenant-context";
import { findUserByEmail } from "@/db/queries/users";
import { upsertMembership, removeMembership } from "@/db/queries/memberships";
import type { FormActionState } from "@/lib/action-state";

export async function addMember(
  tenantSlug: string,
  _prev: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  const { tenant } = await requireTenantRole(tenantSlug, ["owner"]);
  const email = formData.get("email")?.toString().trim();
  const role = formData.get("role")?.toString();
  if (!email) return { error: "Email is required" };
  if (role !== "manager" && role !== "owner") return { error: "Invalid role" };

  const user = await findUserByEmail(email);
  if (!user) return { error: "No account found with that email. Ask them to sign up first." };

  await upsertMembership(tenant.id, user.id, role);
  revalidatePath(`/${tenantSlug}/owner/team`);
}

export async function removeMember(tenantSlug: string, userId: string, _formData: FormData) {
  const { tenant } = await requireTenantRole(tenantSlug, ["owner"]);
  await removeMembership(tenant.id, userId);
  revalidatePath(`/${tenantSlug}/owner/team`);
}
