"use server";

import { redirect } from "next/navigation";
import type { FormActionState } from "@/lib/action-state";
import { forgetTable } from "@/lib/table-cookie";
import { getTenantBySlug } from "@/lib/tenant-context";

export async function leaveTableAction(tenantSlug: string): Promise<FormActionState> {
  const tenant = await getTenantBySlug(tenantSlug);
  if (!tenant) return { error: "Restaurant not found" };
  await forgetTable(tenant);
  redirect(`/${tenant.slug}/menu`);
}
