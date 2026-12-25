"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireLimit } from "@/db/queries/rate-limit";
import { cancelOwnBooking, createBooking } from "@/db/queries/reservations";
import type { FormActionState } from "@/lib/action-state";
import { auth } from "@/lib/auth";
import { clientIp } from "@/lib/client-ip";
import { AppError } from "@/lib/errors";
import { runAction } from "@/lib/run-action";
import { getTenantAccount, getTenantBySlug } from "@/lib/tenant-context";
import { isUuid } from "@/lib/utils";
import { bookingSchema, flattenZodErrors } from "@/lib/validation";

export async function bookAction(slug: string, outletId: string, _prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const tenant = await getTenantBySlug(slug);
  if (!tenant || !isUuid(outletId)) return { error: "Restaurant not found" };
  const parsed = bookingSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };

  let bookingId = "";
  const result = await runAction(async () => {
    if (!(await getTenantAccount(tenant.id)).canChange) throw new AppError(`${tenant.name} is not taking bookings right now`);
    // Each booking holds a table and sends a message, so strangers cannot make many.
    await requireLimit(`book-ip:${tenant.id}:${clientIp(await headers())}`, 10, 60);
    await requireLimit(`book:${tenant.id}:${parsed.data.guestPhone}`, 5, 24 * 60);
    const session = await auth();
    const booking = await createBooking(tenant, { ...parsed.data, outletId }, { customerId: session?.user?.id ?? null });
    bookingId = booking.id;
  });
  if (result.error) return result;
  redirect(`/${tenant.slug}/book/${bookingId}`);
}

/** Whoever has the link may cancel. It holds a long random number and is only sent to the guest. */
export async function cancelBookingAction(slug: string, bookingId: string): Promise<FormActionState> {
  const tenant = await getTenantBySlug(slug);
  if (!tenant) return { error: "Restaurant not found" };
  return runAction(async () => {
    await cancelOwnBooking(tenant.id, bookingId);
    revalidatePath(`/${tenant.slug}`, "layout");
  });
}
