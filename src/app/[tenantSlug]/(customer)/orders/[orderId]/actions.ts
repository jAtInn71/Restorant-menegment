"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { payTestPayment, settleGuestPayment, startGuestPayment } from "@/db/queries/guest-payments";
import { applyPoints, getOrderById } from "@/db/queries/orders";
import { getUser } from "@/db/queries/users";
import { auth } from "@/lib/auth";
import { requireLimit } from "@/db/queries/rate-limit";
import type { FormActionState } from "@/lib/action-state";
import { clientIp } from "@/lib/client-ip";
import { AppError } from "@/lib/errors";
import { runAction } from "@/lib/run-action";
import { getTenantBySlug } from "@/lib/tenant-context";
import { isUuid } from "@/lib/utils";

// Anyone who has the link to an order may pay it, also after the restaurant's
// own subscription ran out: the food was already ordered.

async function requireOrderPage(slug: string, orderId: string) {
  const tenant = await getTenantBySlug(slug);
  if (!tenant || !isUuid(orderId)) throw new AppError("This order was not found");
  await requireLimit(`pay:${clientIp(await headers())}`, 60, 10);
  return tenant;
}

export type Started = Awaited<ReturnType<typeof startGuestPayment>>;

export async function startPaymentAction(slug: string, orderId: string): Promise<{ error?: string; payment?: Started }> {
  let payment: Started | undefined;
  const result = await runAction(async () => {
    payment = await startGuestPayment(await requireOrderPage(slug, orderId), orderId);
  });
  return { error: result.error, payment };
}

/** The payment window says it is done. That is only a hint: whether and what was paid is asked from Razorpay. */
export async function finishPaymentAction(slug: string, orderId: string, paymentId: string): Promise<FormActionState> {
  return runAction(async () => {
    const tenant = await requireOrderPage(slug, orderId);
    if (typeof paymentId !== "string" || !/^pay_\w{5,40}$/.test(paymentId)) throw new AppError("This payment was not found");
    try {
      await settleGuestPayment(tenant.id, paymentId);
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError("Your payment arrived but is not confirmed yet. This page updates by itself in a few minutes");
    }
    revalidatePath(`/${slug}/orders/${orderId}`);
  });
}

export async function testPaymentAction(slug: string, orderId: string): Promise<FormActionState> {
  return runAction(async () => {
    await payTestPayment(await requireOrderPage(slug, orderId), orderId);
    revalidatePath(`/${slug}/orders/${orderId}`);
  });
}

/** Only the person who proved this phone number can use its points. */
export async function usePointsAction(slug: string, orderId: string, points: number): Promise<FormActionState> {
  return runAction(async () => {
    const tenant = await requireOrderPage(slug, orderId);
    const session = await auth();
    const user = session?.user?.id ? await getUser(session.user.id) : null;
    const found = await getOrderById(tenant.id, orderId);
    if (!found) throw new AppError("This order was not found");
    if (!user?.phoneVerified || !user.phone) throw new AppError("Log in with the phone number of this order");
    if (!Number.isInteger(points) || points < 0) throw new AppError("Enter how many points to use");
    await applyPoints({ tenantId: tenant.id, outletId: found.order.outletId, userId: user.id }, orderId, points, user.phone);
    revalidatePath(`/${slug}/orders/${orderId}`);
  });
}
