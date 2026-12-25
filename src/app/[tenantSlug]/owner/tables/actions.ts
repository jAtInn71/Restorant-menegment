"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AppError } from "@/lib/errors";
import { runAction } from "@/lib/run-action";
import { requireOutlet } from "@/lib/tenant-context";
import { tableSchema, flattenZodErrors } from "@/lib/validation";
import { createTable, updateTable, deleteTable, renewTableCode } from "@/db/queries/tables";
import type { FormActionState } from "@/lib/action-state";

function parseTable(formData: FormData) {
  return tableSchema.safeParse({
    name: formData.get("name"),
    capacity: formData.get("capacity"),
  });
}

/** The database allows each table name once per outlet. */
function isDuplicate(err: unknown) {
  const cause = err instanceof Error ? err.cause : undefined;
  return (cause as { code?: string } | undefined)?.code === "23505";
}

async function saveTable(
  tenantSlug: string,
  outletId: string,
  formData: FormData,
  save: (scope: { tenantId: string; outletId: string }, data: { name: string; capacity: number }) => Promise<unknown>,
): Promise<FormActionState> {
  const parsed = parseTable(formData);
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  const result = await runAction(async () => {
    const { tenant } = await requireOutlet(tenantSlug, "tables", outletId);
    try {
      await save({ tenantId: tenant.id, outletId }, parsed.data);
    } catch (err) {
      if (isDuplicate(err)) throw new AppError("A table with that name already exists at this outlet");
      throw err;
    }
  });
  if (result.error) return result;
  revalidatePath(`/${tenantSlug}`, "layout");
  redirect(`/${tenantSlug}/owner/tables`);
}

export async function createTableAction(
  tenantSlug: string,
  outletId: string,
  _prev: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  return saveTable(tenantSlug, outletId, formData, createTable);
}

export async function updateTableAction(
  tenantSlug: string,
  outletId: string,
  tableId: string,
  _prev: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  return saveTable(tenantSlug, outletId, formData, (scope, data) => updateTable(scope, tableId, data));
}

export async function deleteTableAction(
  tenantSlug: string,
  outletId: string,
  tableId: string,
): Promise<FormActionState> {
  return runAction(async () => {
    const { actor } = await requireOutlet(tenantSlug, "tables", outletId);
    await deleteTable(actor, tableId);
    revalidatePath(`/${tenantSlug}`, "layout");
  });
}

export async function renewCodeAction(tenantSlug: string, outletId: string, tableId: string): Promise<FormActionState> {
  return runAction(async () => {
    const { actor } = await requireOutlet(tenantSlug, "tables", outletId);
    await renewTableCode(actor, tableId);
    revalidatePath(`/${tenantSlug}`, "layout");
  });
}
