"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { change, changeWith } from "@/app/admin/run";
import { logPlatform } from "@/db/queries/platform";
import { db } from "@/db";
import {
  agreePlan,
  cancelInvoice,
  checkDocument,
  closeRestaurant,
  reopenRestaurant,
  reviewRestaurant,
  setFree,
  setModule,
  setTrialEnd,
  suspendRestaurant,
} from "@/db/queries/restaurants";
import { getInvoice, markRefunded, payInvoice } from "@/db/queries/subscriptions";
import { endSupportSessions, startSupportSession } from "@/db/queries/support";
import type { FormActionState } from "@/lib/action-state";
import { auth } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { formatCurrency } from "@/lib/format";
import { paymentErrorText, refundPayment, wasRefused } from "@/lib/payments";
import { MODULES } from "@/lib/platform";
import { customPriceSchema, manualPaymentSchema, reasonSchema, reviewSchema, trialSchema } from "@/lib/validation";

const withReason = z.object({ reason: reasonSchema });
const all = (formData: FormData) => Object.fromEntries(formData);

export const reviewAction = async (id: string, accept: boolean, _prev: FormActionState, formData: FormData) =>
  changeWith("manage", [id], reviewSchema, all(formData), (me, { note }) => reviewRestaurant(me, id, accept === true, note));

export const suspendAction = async (id: string, _prev: FormActionState, formData: FormData) =>
  changeWith("manage", [id], withReason, all(formData), (me, { reason }) => suspendRestaurant(me, id, reason));

export const reopenAction = async (id: string) => change("manage", [id], (me) => reopenRestaurant(me, id));

export const closeAction = async (id: string, _prev: FormActionState, formData: FormData) =>
  changeWith("manage", [id], withReason, all(formData), (me, { reason }) => closeRestaurant(me, id, reason));

export const trialAction = async (id: string, _prev: FormActionState, formData: FormData) =>
  changeWith("sell", [id], trialSchema, all(formData), (me, { day, reason }) => setTrialEnd(me, id, day, reason));

export const freeAction = async (id: string, free: boolean) => change("billing", [id], (me) => setFree(me, id, free === true));

export const priceAction = async (id: string, _prev: FormActionState, formData: FormData) =>
  changeWith("billing", [id], customPriceSchema, all(formData), (me, data) =>
    agreePlan(me, id, data),
  );

export const moduleAction = async (id: string, _prev: FormActionState, formData: FormData) =>
  changeWith(
    "billing",
    [id],
    z.object({ module: z.enum(MODULES), state: z.enum(["plan", "on", "off"]) }),
    all(formData),
    (me, { module, state }) => setModule(me, id, module, state === "plan" ? null : state === "on"),
  );

export const checkDocumentAction = async (documentId: string, accept: boolean, _prev: FormActionState, formData: FormData) =>
  changeWith("sell", [documentId], reviewSchema, all(formData), (me, { note }) => checkDocument(me, documentId, accept === true, note));

export const cancelInvoiceAction = async (id: string, invoiceId: string) =>
  change("billing", [id, invoiceId], (me) => cancelInvoice(me, id, invoiceId));

/** Money that came by bank transfer or cash. */
export const recordPaymentAction = async (id: string, invoiceId: string, _prev: FormActionState, formData: FormData) =>
  changeWith("billing", [id, invoiceId], manualPaymentSchema, all(formData), async (me, payment) => {
    if (!(await getInvoice(invoiceId, id))) throw new AppError("This invoice was not found");
    const paid = await payInvoice(invoiceId, payment);
    await logPlatform(db, {
      userId: me,
      tenantId: id,
      action: "invoice.paid",
      summary: `Recorded ${formatCurrency(paid.total)} by ${payment.method} for ${paid.number}, reference ${payment.reference}`,
    });
  });

export const refundAction = async (id: string, invoiceId: string, _prev: FormActionState, formData: FormData) =>
  changeWith("billing", [id, invoiceId], withReason, all(formData), async (me, { reason }) => {
    const invoice = await getInvoice(invoiceId, id);
    if (invoice?.status !== "paid") throw new AppError("Only a paid invoice can be refunded");
    // Money first: a credit note without a refund would be a lie.
    if (invoice.method === "razorpay" && invoice.providerPaymentId) {
      try {
        await refundPayment(invoice.providerPaymentId);
      } catch (err) {
        throw new AppError(
          wasRefused(err) ? `Razorpay refused the refund: ${paymentErrorText(err)}` : "Razorpay did not answer. Try again; it is never paid back twice",
        );
      }
    }
    await markRefunded(invoiceId, reason, me);
  });

export async function supportViewAction(id: string, _prev: FormActionState, formData: FormData): Promise<FormActionState> {
  let slug = "";
  const result = await changeWith("support", [id], withReason, all(formData), async (me, { reason }) => {
    ({ slug } = await startSupportSession(me, id, reason));
  });
  if (!result?.ok) return result;
  redirect(`/${slug}/owner`);
}

/** The button in the red bar of the support view. Works for anyone who has such a view open. */
export async function leaveSupportView() {
  const session = await auth();
  if (session?.user) await endSupportSessions(session.user.id);
  redirect("/admin/restaurants");
}
