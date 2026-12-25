"use server";

import { BOOKING_MOVES, createBooking, giveTable, moveBooking, saveBookingRules, type BookingMove } from "@/db/queries/reservations";
import type { FormActionState } from "@/lib/action-state";
import { perform, submit } from "@/lib/staff-action";
import { bookingRulesSchema, bookingSchema } from "@/lib/validation";

export async function takeBookingAction(slug: string, outletId: string, _prev: FormActionState, formData: FormData) {
  return submit(slug, "bookings", outletId, bookingSchema, formData, ({ actor, tenant }, data) =>
    createBooking(tenant, { ...data, outletId }, { actor }),
  );
}

export async function giveTableAction(slug: string, outletId: string, bookingId: string, _prev: FormActionState, formData: FormData) {
  const tableId = String(formData.get("tableId") ?? "");
  return perform(slug, "bookings", outletId, ({ actor }) => giveTable(actor, bookingId, tableId));
}

/** Also when our own invoice is unpaid: these guests already have a booking. */
export async function moveBookingAction(slug: string, outletId: string, bookingId: string, to: BookingMove): Promise<FormActionState> {
  if (!Object.hasOwn(BOOKING_MOVES, to)) return { error: "Unknown step" };
  return perform(slug, "bookings", outletId, ({ actor }) => moveBooking(actor, bookingId, to), { whenUnpaid: true });
}

export async function saveBookingRulesAction(slug: string, outletId: string, _prev: FormActionState, formData: FormData) {
  return submit(slug, "delivery", outletId, bookingRulesSchema, formData, ({ actor }, data) => saveBookingRules(actor, data));
}
