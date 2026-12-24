"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTenantRole } from "@/lib/tenant-context";
import { tableSchema, flattenZodErrors } from "@/lib/validation";
import { createTable, updateTable, deleteTable } from "@/db/queries/tables";
import type { FormActionState } from "@/lib/action-state";

function parseTable(formData: FormData) {
  return tableSchema.safeParse({
    name: formData.get("name"),
    capacity: formData.get("capacity"),
  });
}

export async function createTableAction(
  tenantSlug: string,
  _prev: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  const { tenant } = await requireTenantRole(tenantSlug, ["owner"]);
  const parsed = parseTable(formData);
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };

  try {
    await createTable(tenant.id, parsed.data);
  } catch {
    return { error: "A table with that name already exists" };
  }

  revalidatePath(`/${tenantSlug}/owner/tables`);
  redirect(`/${tenantSlug}/owner/tables`);
}

export async function updateTableAction(
  tenantSlug: string,
  tableId: string,
  _prev: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  const { tenant } = await requireTenantRole(tenantSlug, ["owner"]);
  const parsed = parseTable(formData);
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };

  try {
    await updateTable(tenant.id, tableId, parsed.data);
  } catch {
    return { error: "A table with that name already exists" };
  }

  revalidatePath(`/${tenantSlug}/owner/tables`);
  redirect(`/${tenantSlug}/owner/tables`);
}

export async function deleteTableAction(tenantSlug: string, tableId: string, _formData: FormData) {
  const { tenant } = await requireTenantRole(tenantSlug, ["owner"]);
  await deleteTable(tenant.id, tableId);
  revalidatePath(`/${tenantSlug}/owner/tables`);
}
