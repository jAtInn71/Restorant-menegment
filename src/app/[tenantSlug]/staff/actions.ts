"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  issueBill,
  recordPayment,
  refundPayment,
  reversePayment,
  voidBill,
} from "@/db/queries/billing";
import { assignDriver, dispatchDelivery, finishDelivery } from "@/db/queries/deliveries";
import { refundOnlinePayment } from "@/db/queries/guest-payments";
import { acknowledgeTicket } from "@/db/queries/kitchen";
import { addItems, advanceItems, applyPoints, cancelOrder, createOrder, setDiscount, setGuest, voidItem } from "@/db/queries/orders";
import { closeShift, openShift } from "@/db/queries/shifts";
import { updateTableStatus } from "@/db/queries/tables";
import type { FormActionState } from "@/lib/action-state";
import { ITEM_MOVES } from "@/lib/order-status";
import { can } from "@/lib/permissions";
import { perform, submit } from "@/lib/staff-action";
import { outletCookie, requirePermission } from "@/lib/tenant-context";
import {
  billSchema,
  closeShiftSchema,
  discountSchema,
  flattenZodErrors,
  guestSchema,
  newStaffOrderSchema,
  openShiftSchema,
  paymentSchema,
  reasonFormSchema,
  refundOnlineSchema,
  refundSchema,
  usePointsSchema,
  voidItemSchema,
  type CartLine,
} from "@/lib/validation";

export async function switchOutlet(slug: string, outletId: string) {
  const { tenant, outlets } = await requirePermission(slug, null);
  if (!outlets.some((o) => o.id === outletId)) return;
  (await cookies()).set(outletCookie(tenant.id), outletId, {
    path: `/${slug}`,
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365,
  });
  // The open page may show something that belongs to the other outlet.
  revalidatePath(`/${slug}`, "layout");
  redirect(`/${slug}`);
}

/** Guests who already ordered can always be served and billed, even when our own invoice is unpaid. */
const FINISHING = { whenUnpaid: true };

// ============ Orders ============

export type StaffOrderInput = {
  orderType: "dine_in" | "takeaway" | "delivery";
  areaId?: string;
  address?: string;
  tableId?: string;
  guestCount?: number;
  guestName?: string;
  guestPhone?: string;
};
export type SendResult = { orderId?: string; error?: string };

export async function placeStaffOrder(
  slug: string,
  outletId: string,
  input: StaffOrderInput,
  items: CartLine[],
  requestKey: string,
): Promise<SendResult> {
  const parsed = newStaffOrderSchema.safeParse(input);
  if (!parsed.success) return { error: Object.values(flattenZodErrors(parsed.error))[0] ?? "Check the order details" };
  let orderId: string | undefined;
  const result = await perform(slug, "takeOrders", outletId, async ({ tenant, userId }) => {
    const { guestName, guestPhone, areaId, address, ...rest } = parsed.data;
    const order = await createOrder(tenant, {
      ...rest,
      delivery: areaId && address ? { areaId, address } : undefined,
      guestName: guestName || undefined,
      guestPhone: guestPhone || undefined,
      outletId,
      source: "staff",
      openedBy: userId,
      items,
      requestKey,
    });
    orderId = order.id;
  });
  return { orderId, error: result.error };
}

export async function addStaffItems(
  slug: string,
  outletId: string,
  orderId: string,
  items: CartLine[],
  requestKey: string,
): Promise<SendResult> {
  const result = await perform(slug, "takeOrders", outletId, ({ tenant, actor }) =>
    addItems(tenant, actor, orderId, items, requestKey),
  );
  return result.error ? { error: result.error } : { orderId };
}

export async function moveItems(
  slug: string,
  outletId: string,
  orderId: string,
  to: keyof typeof ITEM_MOVES,
  only: { itemId?: string; ticketId?: string },
): Promise<FormActionState> {
  if (!Object.hasOwn(ITEM_MOVES, to)) return { error: "Unknown step" };
  return perform(slug, to === "served" ? "takeOrders" : "cook", outletId, ({ actor }) =>
    advanceItems(actor, orderId, to, only),
    FINISHING,
  );
}

export async function acknowledgeCancel(slug: string, outletId: string, ticketId: string): Promise<FormActionState> {
  return perform(slug, "cook", outletId, () => acknowledgeTicket(outletId, ticketId), FINISHING);
}

export async function voidItemAction(
  slug: string,
  outletId: string,
  orderId: string,
  itemId: string,
  _prev: FormActionState,
  formData: FormData,
) {
  return submit(slug, "adjust", outletId, voidItemSchema, formData, ({ tenant, actor }, data) =>
    voidItem(tenant.timezone, actor, orderId, itemId, data.quantity, data.reason),
    FINISHING,
  );
}

export async function cancelOrderAction(
  slug: string,
  outletId: string,
  orderId: string,
  _prev: FormActionState,
  formData: FormData,
) {
  return submit(slug, "adjust", outletId, reasonFormSchema, formData, ({ tenant, actor }, data) =>
    cancelOrder(tenant.timezone, actor, orderId, data.reason),
    FINISHING,
  );
}

export async function discountAction(
  slug: string,
  outletId: string,
  orderId: string,
  _prev: FormActionState,
  formData: FormData,
) {
  return submit(slug, "takePayment", outletId, discountSchema, formData, ({ tenant, role, actor }, data) =>
    setDiscount(actor, orderId, data, can(role, "adjust") ? undefined : tenant.cashierDiscountLimit),
    FINISHING,
  );
}

export async function removeDiscount(slug: string, outletId: string, orderId: string): Promise<FormActionState> {
  return perform(slug, "takePayment", outletId, ({ actor }) => setDiscount(actor, orderId, null), FINISHING);
}

export async function setGuestAction(slug: string, outletId: string, orderId: string, _prev: FormActionState, formData: FormData) {
  return submit(slug, "takeOrders", outletId, guestSchema, formData, ({ actor }, data) => setGuest(actor, orderId, data), FINISHING);
}

export async function usePointsAction(slug: string, outletId: string, orderId: string, _prev: FormActionState, formData: FormData) {
  return submit(slug, "takePayment", outletId, usePointsSchema, formData, ({ actor }, data) => applyPoints(actor, orderId, data.points), FINISHING);
}

export async function setTableStatus(
  slug: string,
  outletId: string,
  tableId: string,
  status: "available" | "reserved" | "cleaning",
): Promise<FormActionState> {
  if (!["available", "reserved", "cleaning"].includes(status)) return { error: "Unknown status" };
  return perform(slug, "takeOrders", outletId, ({ actor }) => updateTableStatus(actor, tableId, status), FINISHING);
}

// ============ Bills and payments ============

export async function issueBillAction(
  slug: string,
  outletId: string,
  orderId: string,
  _prev: FormActionState,
  formData: FormData,
) {
  return submit(slug, "takePayment", outletId, billSchema, formData, ({ tenant, actor }, data) =>
    issueBill(tenant, actor, orderId, data),
    FINISHING,
  );
}

export async function voidBillAction(
  slug: string,
  outletId: string,
  orderId: string,
  _prev: FormActionState,
  formData: FormData,
) {
  return submit(slug, "adjust", outletId, reasonFormSchema, formData, ({ tenant, actor }, data) =>
    voidBill(tenant, actor, orderId, data.reason),
    FINISHING,
  );
}

export async function paymentAction(
  slug: string,
  outletId: string,
  orderId: string,
  _prev: FormActionState,
  formData: FormData,
) {
  return submit(slug, "takePayment", outletId, paymentSchema, formData, ({ actor }, data) =>
    recordPayment(actor, orderId, data),
    FINISHING,
  );
}

export async function reversePaymentAction(
  slug: string,
  outletId: string,
  orderId: string,
  paymentId: string,
  _prev: FormActionState,
  formData: FormData,
) {
  return submit(slug, "adjust", outletId, reasonFormSchema, formData, ({ actor }, data) =>
    reversePayment(actor, orderId, paymentId, data.reason),
    FINISHING,
  );
}

export async function refundAction(
  slug: string,
  outletId: string,
  orderId: string,
  paymentId: string,
  _prev: FormActionState,
  formData: FormData,
) {
  return submit(slug, "adjust", outletId, refundSchema, formData, ({ tenant, actor }, data) =>
    refundPayment(tenant, actor, orderId, paymentId, data),
    FINISHING,
  );
}

export async function refundOnlineAction(
  slug: string,
  outletId: string,
  orderId: string,
  paymentId: string,
  _prev: FormActionState,
  formData: FormData,
) {
  return submit(slug, "adjust", outletId, refundOnlineSchema, formData, ({ actor }, data) =>
    refundOnlinePayment(actor, orderId, paymentId, data),
    FINISHING,
  );
}

// ============ Deliveries ============

export async function assignDriverAction(slug: string, outletId: string, orderId: string, _prev: FormActionState, formData: FormData) {
  return perform(slug, "dispatch", outletId, ({ actor }) => assignDriver(actor, orderId, formData.get("driverId")?.toString() || null), FINISHING);
}

/** Drivers may only move what was given to them. */
export async function moveDelivery(slug: string, outletId: string, orderId: string, to: "dispatched" | "delivered"): Promise<FormActionState> {
  if (to !== "dispatched" && to !== "delivered") return { error: "Unknown step" };
  const move = to === "dispatched" ? dispatchDelivery : finishDelivery;
  return perform(slug, "deliver", outletId, ({ actor, role }) => move(actor, orderId, !can(role, "dispatch")), FINISHING);
}

// ============ Shifts ============

export async function openShiftAction(slug: string, outletId: string, _prev: FormActionState, formData: FormData) {
  return submit(slug, "takePayment", outletId, openShiftSchema, formData, ({ actor }, data) =>
    openShift(actor, data.openingCash),
    FINISHING,
  );
}

export async function closeShiftAction(slug: string, outletId: string, _prev: FormActionState, formData: FormData) {
  return submit(slug, "takePayment", outletId, closeShiftSchema, formData, ({ actor }, data) =>
    closeShift(actor, data.countedCash, data.note || undefined),
    FINISHING,
  );
}
