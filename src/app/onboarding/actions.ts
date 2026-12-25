"use server";

import { redirect } from "next/navigation";
import { requireLimit } from "@/db/queries/rate-limit";
import { createTenant } from "@/db/queries/tenants";
import type { FormActionState } from "@/lib/action-state";
import { auth } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { runAction } from "@/lib/run-action";
import { flattenZodErrors, tenantSchema } from "@/lib/validation";

export async function createTenantAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const session = await auth();
  if (!session?.user) redirect("/login?callbackUrl=/onboarding");
  const { user } = session;

  const parsed = tenantSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  const result = await runAction(async () => {
    if (!user.verified || !user.email) throw new AppError("Please confirm your email first");
    await requireLimit(`restaurant:${user.id}`, 5, 24 * 60);
    try {
      await createTenant(parsed.data, { id: user.id, email: user.email });
    } catch (err) {
      const cause = err instanceof Error ? (err.cause as { code?: string } | undefined) : undefined;
      if (cause?.code === "23505") throw new AppError("That web address is already taken. Please choose another");
      throw err;
    }
  });
  if (result.error) return result;
  redirect(`/${parsed.data.slug}/owner/setup`);
}
