"use server";

import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { tenantSchema, flattenZodErrors } from "@/lib/validation";
import { createTenant } from "@/db/queries/tenants";
import { upsertMembership } from "@/db/queries/memberships";
import type { FormActionState } from "@/lib/action-state";

export async function createTenantAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const session = await auth();
  if (!session?.user) redirect("/login?callbackUrl=/onboarding");

  const parsed = tenantSchema.safeParse({
    slug: formData.get("slug"),
    name: formData.get("name"),
    address: formData.get("address") || undefined,
    phone: formData.get("phone") || undefined,
    brandColor: formData.get("brandColor") || undefined,
  });
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };

  let tenant;
  try {
    tenant = await createTenant(parsed.data);
  } catch {
    return { fieldErrors: { slug: "That URL slug is already taken" } };
  }

  await upsertMembership(tenant.id, session.user.id, "owner");
  redirect(`/${tenant.slug}/owner`);
}
