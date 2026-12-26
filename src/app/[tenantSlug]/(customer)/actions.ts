"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import type { FormActionState } from "@/lib/action-state";
import { isLanguage, LANGUAGE_COOKIE } from "@/lib/i18n";
import { forgetTable } from "@/lib/table-cookie";
import { getTenantBySlug } from "@/lib/tenant-context";

export async function leaveTableAction(tenantSlug: string): Promise<FormActionState> {
  const tenant = await getTenantBySlug(tenantSlug);
  if (!tenant) return { error: "Restaurant not found" };
  await forgetTable(tenant);
  redirect(`/${tenant.slug}/menu`);
}

export async function setLanguageAction(tenantSlug: string, language: string): Promise<FormActionState> {
  if (!isLanguage(language)) return { error: "Unknown language" };
  (await cookies()).set(LANGUAGE_COOKIE, language, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 365 * 24 * 3600 });
  revalidatePath(`/${tenantSlug}`, "layout");
  return { ok: true };
}
