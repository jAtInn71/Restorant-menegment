"use server";

import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { getTenantAccount, getTenantBySlug } from "@/lib/tenant-context";
import { cartLinesSchema, guestCheckoutSchema, flattenZodErrors, type CartLine } from "@/lib/validation";
import { requireLimit } from "@/db/queries/rate-limit";
import { createOrder } from "@/db/queries/orders";
import type { FormActionState } from "@/lib/action-state";
import { AppError } from "@/lib/errors";
import { clientIp } from "@/lib/client-ip";
import { runAction } from "@/lib/run-action";

export type CheckoutState = (NonNullable<FormActionState> & { orderId?: string }) | undefined;

const loggedInOrderSchema = guestCheckoutSchema.omit({ guestName: true, guestPhone: true });

export async function submitOrder(
  tenantSlug: string,
  cartItems: CartLine[],
  requestKey: string,
  formData: FormData,
): Promise<CheckoutState> {
  const tenant = await getTenantBySlug(tenantSlug);
  if (!tenant) return { error: "Restaurant not found" };
  const cart = cartLinesSchema.safeParse(cartItems);
  if (!cart.success) return { error: "Your cart is empty or has an invalid quantity" };

  const session = await auth();
  const text = (name: string) => formData.get(name)?.toString() || undefined;
  const schema = session?.user ? loggedInOrderSchema : guestCheckoutSchema;
  const parsed = schema.safeParse({
    guestName: text("guestName"),
    guestPhone: text("guestPhone"),
    outletId: text("outletId"),
    orderType: text("orderType"),
    tableId: text("tableId"),
    tableNumber: text("tableNumber"),
  });
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };

  let orderId: string | undefined;
  const result = await runAction(async () => {
    if (!(await getTenantAccount(tenant.id)).canChange) {
      throw new AppError(`${tenant.name} is not taking online orders right now`);
    }
    // Guests in one dining room share an address, so that limit is wide and the one per phone is narrow.
    await requireLimit(`order-ip:${tenant.id}:${clientIp(await headers())}`, 40, 10);
    const person = session?.user?.id ?? ("guestPhone" in parsed.data ? parsed.data.guestPhone : "");
    await requireLimit(`order:${tenant.id}:${person}`, 6, 10);
    const order = await createOrder(tenant, {
      ...parsed.data,
      source: "online",
      customerId: session?.user?.id ?? null,
      items: cart.data,
      requestKey: typeof requestKey === "string" && requestKey.length >= 16 ? requestKey.slice(0, 100) : undefined,
    });
    orderId = order.id;
  });
  return { ...result, orderId };
}
