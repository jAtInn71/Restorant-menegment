"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { saveBusiness, saveTax, skipStep } from "@/db/queries/setup";
import type { FormActionState } from "@/lib/action-state";
import { runAction } from "@/lib/run-action";
import { requireChange } from "@/lib/tenant-context";
import { businessSetupSchema, flattenZodErrors, percentToRate, taxSetupSchema } from "@/lib/validation";

export async function saveBusinessAction(slug: string, _prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const parsed = businessSetupSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  return runAction(async () => {
    const { tenant, userId } = await requireChange(slug, "administer");
    await saveBusiness({ tenantId: tenant.id, userId }, parsed.data);
    revalidatePath(`/${slug}`, "layout");
  });
}

export async function saveTaxAction(slug: string, _prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const parsed = taxSetupSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  return runAction(async () => {
    const { tenant, userId } = await requireChange(slug, "administer");
    const { taxPercent, pricesIncludeTax } = parsed.data;
    await saveTax({ tenantId: tenant.id, userId }, { taxRate: percentToRate(taxPercent), pricesIncludeTax });
    revalidatePath(`/${slug}`, "layout");
  });
}

export async function skipStepAction(slug: string, step: "tables" | "team"): Promise<FormActionState> {
  if (step !== "tables" && step !== "team") return { error: "This step cannot be skipped" };
  return runAction(async () => {
    const { tenant } = await requireChange(slug, "administer");
    await skipStep(db, tenant.id, step);
    revalidatePath(`/${slug}`, "layout");
  });
}
