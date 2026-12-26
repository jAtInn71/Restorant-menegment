"use server";

import { revalidatePath } from "next/cache";
import { adjustPoints, saveLoyaltyRules } from "@/db/queries/loyalty";
import type { FormActionState } from "@/lib/action-state";
import { runAction } from "@/lib/run-action";
import { requireChange } from "@/lib/tenant-context";
import { adjustPointsSchema, flattenZodErrors, loyaltyRulesSchema } from "@/lib/validation";

export async function saveRulesAction(slug: string, _prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const parsed = loyaltyRulesSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  return runAction(async () => {
    const { actor } = await requireChange(slug, "administer");
    await saveLoyaltyRules(actor, parsed.data);
    revalidatePath(`/${slug}`, "layout");
  });
}

export async function adjustPointsAction(slug: string, _prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const parsed = adjustPointsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  return runAction(async () => {
    const { actor } = await requireChange(slug, "administer");
    await adjustPoints(actor, parsed.data.phone, parsed.data.points, parsed.data.note);
    revalidatePath(`/${slug}/owner/loyalty`);
  });
}
