"use server";

import { revalidatePath } from "next/cache";
import { createApiKey, revokeApiKey } from "@/db/queries/api";
import type { FormActionState } from "@/lib/action-state";
import { runAction } from "@/lib/run-action";
import { requireChange } from "@/lib/tenant-context";
import { apiKeySchema, flattenZodErrors } from "@/lib/validation";

export type NewKeyState = (NonNullable<FormActionState> & { key?: string }) | undefined;

export async function createKeyAction(slug: string, _prev: NewKeyState, formData: FormData): Promise<NewKeyState> {
  const parsed = apiKeySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  let key: string | undefined;
  const result = await runAction(async () => {
    const { actor } = await requireChange(slug, "administer");
    key = await createApiKey(actor, parsed.data.name);
    revalidatePath(`/${slug}/owner/api`);
  });
  return { ...result, key };
}

export async function revokeKeyAction(slug: string, keyId: string): Promise<FormActionState> {
  return runAction(async () => {
    const { actor } = await requireChange(slug, "administer");
    await revokeApiKey(actor, keyId);
    revalidatePath(`/${slug}/owner/api`);
  });
}
