"use server";

import { revalidatePath } from "next/cache";
import { requireTenantRole } from "@/lib/tenant-context";
import { updateTableStatus } from "@/db/queries/tables";
import type { tables } from "@/db/schema";

export async function setTableStatus(
  tenantSlug: string,
  tableId: string,
  status: (typeof tables.$inferSelect)["status"],
  _formData: FormData,
) {
  const { tenant } = await requireTenantRole(tenantSlug, ["manager", "owner"]);
  await updateTableStatus(tenant.id, tableId, status);
  revalidatePath(`/${tenantSlug}/manager/tables`);
}
