import { notFound } from "next/navigation";
import { getOrderById } from "@/db/queries/orders";
import { requirePermission } from "@/lib/tenant-context";

/** The order may be at any outlet this person works at, so links keep working after switching outlet. */
export async function loadStaffOrder(slug: string, orderId: string) {
  const ctx = await requirePermission(slug, "takeOrders");
  const found = await getOrderById(ctx.tenant.id, orderId);
  const outlet = ctx.outlets.find((o) => o.id === found?.order.outletId);
  if (!found || !outlet) notFound();
  return { ...ctx, ...found, outlet };
}
