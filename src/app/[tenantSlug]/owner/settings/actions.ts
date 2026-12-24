"use server";

import { revalidatePath } from "next/cache";
import { requireChange } from "@/lib/tenant-context";
import { flattenZodErrors, percentToRate, tenantSettingsSchema } from "@/lib/validation";
import { updateTenantSettings } from "@/db/queries/tenants";
import { runAction } from "@/lib/run-action";
import type { FormActionState } from "@/lib/action-state";

export async function saveSettings(
  tenantSlug: string,
  _prev: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  const parsed = tenantSettingsSchema.safeParse({
    ...Object.fromEntries(formData),
    pricesIncludeTax: formData.get("pricesIncludeTax") === "on",
    roundOff: formData.get("roundOff") === "on",
  });
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };

  const { taxPercent, address, phone, legalName, billFooter, ...rest } = parsed.data;
  return runAction(async () => {
    const { tenant, userId } = await requireChange(tenantSlug, "administer");
    const data = {
      ...rest,
      address: address || null,
      phone: phone || null,
      legalName: legalName || null,
      billFooter: billFooter || null,
      taxRate: percentToRate(taxPercent),
    };
    await updateTenantSettings(tenant.id, data, userId);
    revalidatePath(`/${tenantSlug}`, "layout");
  });
}
