"use server";

import { auth } from "@/lib/auth";
import { getTenantBySlug } from "@/lib/tenant-context";
import { guestCheckoutSchema, flattenZodErrors } from "@/lib/validation";
import { createOrder, type CartLine } from "@/db/queries/orders";
import { getTableById } from "@/db/queries/tables";

export type CheckoutState =
  | { error?: string; fieldErrors?: Record<string, string>; orderId?: string }
  | undefined;

const loggedInOrderSchema = guestCheckoutSchema.pick({ orderType: true, tableId: true, tableNumber: true });

export async function submitOrder(
  tenantSlug: string,
  cartItems: CartLine[],
  _prev: CheckoutState,
  formData: FormData,
): Promise<CheckoutState> {
  const tenant = await getTenantBySlug(tenantSlug);
  if (!tenant) return { error: "Restaurant not found" };
  if (cartItems.length === 0) return { error: "Your cart is empty" };

  const session = await auth();

  const raw = {
    guestName: formData.get("guestName")?.toString() || undefined,
    guestPhone: formData.get("guestPhone")?.toString() || undefined,
    orderType: formData.get("orderType")?.toString(),
    tableId: formData.get("tableId")?.toString() || undefined,
    tableNumber: formData.get("tableNumber")?.toString() || undefined,
  };

  const schema = session?.user ? loggedInOrderSchema : guestCheckoutSchema;
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };

  const data = parsed.data as {
    guestName?: string;
    guestPhone?: string;
    orderType: "dine_in" | "takeaway";
    tableId?: string;
    tableNumber?: string;
  };

  let tableId: string | undefined;
  let tableNumber = data.tableNumber;
  if (data.tableId) {
    const table = await getTableById(tenant.id, data.tableId);
    if (!table) return { fieldErrors: { tableId: "Selected table was not found" } };
    tableId = table.id;
    tableNumber = table.name;
  }

  try {
    const order = await createOrder(tenant.id, Number(tenant.taxRate), {
      customerId: session?.user?.id ?? null,
      guestName: data.guestName,
      guestPhone: data.guestPhone,
      orderType: data.orderType,
      tableId,
      tableNumber,
      items: cartItems.map((line) => ({ menuItemId: line.menuItemId, quantity: line.quantity })),
    });
    return { orderId: order.id };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not place order" };
  }
}
