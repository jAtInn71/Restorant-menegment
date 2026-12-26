import { addStaffItems, placeStaffOrder } from "@/app/[tenantSlug]/staff/actions";
import { findOrderForWaiting } from "@/db/queries/orders";
import { requirePermission } from "@/lib/tenant-context";
import { waitingOrderSchema } from "@/lib/validation";

/**
 * Takes an order that a device kept while it was offline. An address of its own,
 * because a server action would no longer be known after an update of the app.
 */
export async function POST(request: Request, { params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  // Other websites cannot send this type without asking the browser first, which refuses.
  if (!request.headers.get("content-type")?.startsWith("application/json")) return new Response(null, { status: 415 });
  const { tenant } = await requirePermission(tenantSlug, "takeOrders");
  const parsed = waitingOrderSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "This order could not be read. Please enter it again" }, { status: 422 });
  const { key, outletId, order, guest, lines } = parsed.data;

  const target = "orderId" in order ? { orderId: order.orderId, arrived: false } : await findOrderForWaiting(tenant.id, outletId, key, order.tableId);
  const result = target?.arrived
    ? { orderId: target.orderId }
    : target
      ? await addStaffItems(tenantSlug, outletId, target.orderId, lines, key)
      : await placeStaffOrder(tenantSlug, outletId, { ...guest, ...(order as Exclude<typeof order, { orderId: string }>) }, lines, key);
  return Response.json(result, { status: result.orderId ? 200 : 422 });
}
