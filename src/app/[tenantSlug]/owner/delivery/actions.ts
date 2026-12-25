"use server";

import { saveDeliveryArea } from "@/db/queries/deliveries";
import type { FormActionState } from "@/lib/action-state";
import { submit } from "@/lib/staff-action";
import { deliveryAreaSchema } from "@/lib/validation";

export async function saveAreaAction(slug: string, outletId: string, areaId: string | null, _prev: FormActionState, formData: FormData) {
  return submit(slug, "delivery", outletId, deliveryAreaSchema, formData, ({ actor }, data) => saveDeliveryArea(actor, areaId, data));
}
