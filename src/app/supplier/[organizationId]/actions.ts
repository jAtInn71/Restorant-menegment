"use server";

import { redirect } from "next/navigation";
import { endConnectionBySupplier, savePrivatePrices, saveTerms } from "@/db/queries/supplier-connections";
import { cancelDelivery, createDelivery, sendDelivery } from "@/db/queries/supplier-deliveries";
import { createBill, decidePayment, recordPayment, reversePayment, type SupplierBill } from "@/db/queries/supplier-money";
import { answerOrder, rejectOrder } from "@/db/queries/supplier-orders";
import {
  cancelColleagueInvite,
  inviteColleague,
  removeColleague,
  saveOrganization,
  saveProduct,
} from "@/db/queries/supplier-organizations";
import { requireLimit } from "@/db/queries/rate-limit";
import type { FormActionState, LinkState } from "@/lib/action-state";
import { asSupplier, asSupplierWith } from "@/lib/supplier-context";
import {
  answerSchema,
  colleagueSchema,
  organizationSchema,
  privatePricesSchema,
  productSchema,
  reasonFormSchema,
  rowsFrom,
  supplierBillSchema,
  supplierDeliverySchema,
  supplierPaymentSchema,
  termsSchema,
} from "@/lib/validation";

type Prev = FormActionState;
const all = (form: FormData) => Object.fromEntries(form);

// ============ Orders and deliveries ============

export async function answerOrderAction(org: string, orderId: string, _: Prev, form: FormData) {
  const input = { ...all(form), lines: rowsFrom(form, ["quantity", "price"]) };
  return asSupplierWith(org, "staff", [orderId], answerSchema, input, (actor, data) => answerOrder(actor, orderId, data));
}

export async function rejectOrderAction(org: string, orderId: string, _: Prev, form: FormData) {
  return asSupplierWith(org, "staff", [orderId], reasonFormSchema, all(form), (actor, { reason }) => rejectOrder(actor, orderId, reason));
}

export async function createDeliveryAction(org: string, orderId: string, _: Prev, form: FormData) {
  const input = { ...all(form), lines: rowsFrom(form, ["quantity", "batch", "expiresOn"]) };
  return asSupplierWith(org, "staff", [orderId], supplierDeliverySchema, input, (actor, { lines, ...data }) =>
    createDelivery(actor, orderId, { ...data, lines: lines.map(({ id, ...line }) => ({ ...line, orderLineId: id })) }),
  );
}

export async function sendDeliveryAction(org: string, deliveryId: string) {
  return asSupplier(org, "staff", [deliveryId], (actor) => sendDelivery(actor, deliveryId));
}

export async function cancelDeliveryAction(org: string, deliveryId: string, _: Prev, form: FormData) {
  return asSupplierWith(org, "staff", [deliveryId], reasonFormSchema, all(form), (actor, { reason }) =>
    cancelDelivery(actor, deliveryId, reason),
  );
}

export async function createBillAction(org: string, deliveryId: string, kind: SupplierBill["kind"], _: Prev, form: FormData) {
  let id = "";
  const input = { ...all(form), gst: rowsFrom(form, ["gst"]) };
  const result = await asSupplierWith(org, "staff", [deliveryId], supplierBillSchema, input, async (actor, { gst, ...data }) => {
    const gstRates = Object.fromEntries(gst.map((g) => [g.id, g.gst]));
    id = (await createBill(actor, deliveryId, kind === "credit_note" ? "credit_note" : "invoice", { ...data, gstRates })).id;
  });
  if (result.ok) redirect(`/supplier/${org}/bills/${id}`);
  return result;
}

// ============ Restaurants ============

export async function saveTermsAction(org: string, connectionId: string, _: Prev, form: FormData) {
  return asSupplierWith(org, "owner", [connectionId], termsSchema, all(form), (actor, data) => saveTerms(actor, connectionId, data));
}

export async function savePrivatePricesAction(org: string, connectionId: string, _: Prev, form: FormData) {
  return asSupplierWith(org, "owner", [connectionId], privatePricesSchema, { prices: rowsFrom(form, ["price"]) }, (actor, { prices }) =>
    savePrivatePrices(actor, connectionId, prices.map((p) => ({ productId: p.id, price: p.price }))),
  );
}

export async function endConnectionAction(org: string, connectionId: string) {
  return asSupplier(org, "owner", [connectionId], (actor) => endConnectionBySupplier(actor, connectionId));
}

export async function recordPaymentAction(org: string, connectionId: string, _: Prev, form: FormData) {
  return asSupplierWith(org, "staff", [connectionId], supplierPaymentSchema, all(form), (actor, data) =>
    recordPayment(actor, connectionId, data),
  );
}

export async function confirmPaymentAction(org: string, paymentId: string) {
  return asSupplier(org, "staff", [paymentId], (actor) => decidePayment(actor, paymentId, null));
}

export async function refusePaymentAction(org: string, paymentId: string, _: Prev, form: FormData) {
  return asSupplierWith(org, "staff", [paymentId], reasonFormSchema, all(form), (actor, { reason }) => decidePayment(actor, paymentId, reason));
}

export async function reversePaymentAction(org: string, paymentId: string, _: Prev, form: FormData) {
  return asSupplierWith(org, "owner", [paymentId], reasonFormSchema, all(form), (actor, { reason }) => reversePayment(actor, paymentId, reason));
}

// ============ Company ============

export async function saveProductAction(org: string, productId: string | null, _: Prev, form: FormData) {
  const result = await asSupplierWith(org, "owner", productId ? [productId] : [], productSchema, all(form), (actor, data) =>
    saveProduct(actor, productId, data),
  );
  if (result.ok) redirect(`/supplier/${org}/products`);
  return result;
}

export async function saveCompanyAction(org: string, _: Prev, form: FormData) {
  return asSupplierWith(org, "owner", [], organizationSchema, all(form), (actor, data) => saveOrganization(actor, data));
}

export async function inviteColleagueAction(org: string, _: LinkState, form: FormData): Promise<LinkState> {
  let token = "";
  const result = await asSupplierWith(org, "owner", [], colleagueSchema, all(form), async (actor, data) => {
    await requireLimit(`colleague-invite:${org}`, 30, 24 * 60);
    token = await inviteColleague(actor, data);
  });
  return result.ok ? { ...result, path: `/supplier/invite/${token}` } : result;
}

export async function cancelColleagueInviteAction(org: string, invitationId: string) {
  return asSupplier(org, "owner", [invitationId], (actor) => cancelColleagueInvite(actor, invitationId));
}

export async function removeColleagueAction(org: string, userId: string) {
  return asSupplier(org, "owner", [userId], (actor) => removeColleague(actor, userId));
}
