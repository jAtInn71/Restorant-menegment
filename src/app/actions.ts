"use server";

import { headers } from "next/headers";
import { db } from "@/db";
import { leads } from "@/db/schema";
import { queueEmail } from "@/db/queries/emails";
import { getPlatformSettings } from "@/db/queries/platform";
import { requireLimit } from "@/db/queries/rate-limit";
import type { FormActionState } from "@/lib/action-state";
import { clientIp } from "@/lib/client-ip";
import { siteUrl } from "@/lib/mail";
import { runAction } from "@/lib/run-action";
import { flattenZodErrors, leadSchema } from "@/lib/validation";

export async function requestDemoAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  // Only programs fill in the field people cannot see.
  if (formData.get("website")) return { ok: true };
  const parsed = leadSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  return runAction(async () => {
    await requireLimit(`demo:${clientIp(await headers())}`, 5, 60);
    await db.transaction(async (tx) => {
      await tx.insert(leads).values({ ...parsed.data, email: parsed.data.email || null });
      const { supportEmail } = await getPlatformSettings(tx);
      if (supportEmail) {
        await queueEmail(tx, {
          to: supportEmail,
          subject: `Demo request: ${parsed.data.restaurant}`,
          body: `${parsed.data.name}, ${parsed.data.phone}\n\n${siteUrl("/admin/leads")}`,
        });
      }
    });
  });
}
