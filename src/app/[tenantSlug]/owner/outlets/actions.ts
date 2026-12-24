"use server";

import { revalidatePath } from "next/cache";
import { saveOutlet } from "@/db/queries/outlets";
import type { FormActionState } from "@/lib/action-state";
import { runAction } from "@/lib/run-action";
import { requireChange } from "@/lib/tenant-context";
import { flattenZodErrors, outletSchema } from "@/lib/validation";

export async function saveOutletAction(
  tenantSlug: string,
  outletId: string | null,
  _prev: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  const parsed = outletSchema.safeParse({
    ...Object.fromEntries(formData),
    isActive: outletId === null || formData.get("isActive") === "on",
    acceptingOrders: formData.get("acceptingOrders") === "on",
  });
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  const { address, phone, gstin, fssaiNumber, ...rest } = parsed.data;
  return runAction(async () => {
    const { tenant, userId } = await requireChange(tenantSlug, "administer");
    await saveOutlet({ tenantId: tenant.id, userId }, outletId, {
      ...rest,
      address: address || null,
      phone: phone || null,
      gstin: gstin || null,
      fssaiNumber: fssaiNumber || null,
    });
    revalidatePath(`/${tenantSlug}`, "layout");
  });
}
