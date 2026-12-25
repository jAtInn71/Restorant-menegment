"use server";

import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { getTenantAccount, getTenantBySlug } from "@/lib/tenant-context";
import { cartLinesSchema, guestCheckoutSchema, flattenZodErrors, type CartLine } from "@/lib/validation";
import { requireLimit } from "@/db/queries/rate-limit";
import { createOrder } from "@/db/queries/orders";
import type { FormActionState } from "@/lib/action-state";
import { AppError } from "@/lib/errors";
import { currentTable } from "@/lib/table-cookie";
import { clientIp } from "@/lib/client-ip";
import { runAction } from "@/lib/run-action";

export type CheckoutState = (NonNullable<FormActionState> & { orderId?: string }) | undefined;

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
  const parsed = guestCheckoutSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  const { data } = parsed;

  let orderId: string | undefined;
  const result = await runAction(async () => {
    if (!(await getTenantAccount(tenant.id)).canChange) {
      throw new AppError(`${tenant.name} is not taking online orders right now`);
    }
    // The table comes from the scanned code, so nobody can order for a table from home.
    const seat = data.orderType === "dine_in" ? await currentTable(tenant.id) : null;
    if (data.orderType === "dine_in" && !seat) throw new AppError("Please scan the QR code on your table again");

    // Guests in one dining room share an address, so that limit is wide and the others are narrow.
    await requireLimit(`order-ip:${tenant.id}:${clientIp(await headers())}`, 40, 10);
    if (seat) await requireLimit(`order-table:${seat.table.id}`, 20, 10);
    else await requireLimit(`order:${tenant.id}:${session?.user?.id ?? data.guestPhone}`, 6, 10);
    const order = await createOrder(tenant, {
      orderType: data.orderType,
      outletId: data.orderType === "dine_in" ? seat!.outlet.id : data.outletId,
      tableId: seat?.table.id,
      delivery: data.orderType === "delivery" ? { areaId: data.areaId, address: data.address } : undefined,
      guestName: data.guestName || undefined,
      guestPhone: data.guestPhone || undefined,
      source: "online",
      customerId: session?.user?.id ?? null,
      items: cart.data,
      requestKey: typeof requestKey === "string" && requestKey.length >= 16 ? requestKey.slice(0, 100) : undefined,
    });
    orderId = order.id;
  });
  return { ...result, orderId };
}
