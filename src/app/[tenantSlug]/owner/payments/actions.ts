"use server";

import { revalidatePath } from "next/cache";
import { savePaymentAccount } from "@/db/queries/guest-payments";
import { requireLimit } from "@/db/queries/rate-limit";
import type { FormActionState } from "@/lib/action-state";
import { runAction } from "@/lib/run-action";
import { requireChange } from "@/lib/tenant-context";
import { flattenZodErrors, paymentAccountSchema } from "@/lib/validation";

export async function savePaymentAccountAction(slug: string, _prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const parsed = paymentAccountSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  return runAction(async () => {
    const { tenant, userId } = await requireChange(slug, "administer");
    await requireLimit(`payment-keys:${tenant.id}`, 20, 60);
    await savePaymentAccount({ tenantId: tenant.id, userId }, parsed.data);
    revalidatePath(`/${slug}`, "layout");
  });
}
