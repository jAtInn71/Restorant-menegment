"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { setTenantActive } from "@/db/queries/tenants";

export async function toggleTenantActive(tenantId: string, nextActive: boolean, _formData: FormData) {
  const session = await auth();
  if (session?.user?.platformRole !== "admin") throw new Error("Forbidden");

  await setTenantActive(tenantId, nextActive);
  revalidatePath("/admin/tenants");
}
