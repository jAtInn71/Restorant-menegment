"use server";

import { revalidatePath } from "next/cache";
import { requireTenantRole } from "@/lib/tenant-context";
import { updateOrderStatus } from "@/db/queries/orders";
import type { orders } from "@/db/schema";

type OrderStatus = (typeof orders.$inferSelect)["status"];

export async function advanceStatus(
  tenantSlug: string,
  orderId: string,
  nextStatus: OrderStatus,
  _formData: FormData,
) {
  const { tenant } = await requireTenantRole(tenantSlug, ["manager", "owner"]);
  await updateOrderStatus(tenant.id, orderId, nextStatus);
  revalidatePath(`/${tenantSlug}/manager/orders`);
}

export async function cancelOrder(tenantSlug: string, orderId: string, _formData: FormData) {
  const { tenant } = await requireTenantRole(tenantSlug, ["manager", "owner"]);
  await updateOrderStatus(tenant.id, orderId, "cancelled");
  revalidatePath(`/${tenantSlug}/manager/orders`);
}
