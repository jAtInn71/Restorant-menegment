"use server";

import { revalidatePath } from "next/cache";
import { saveDocument } from "@/db/queries/restaurants";
import { cancelSubscription, choosePlan, getInvoice, payInvoice, saveBillingDetails, getOpenInvoice, stopAutopay } from "@/db/queries/subscriptions";
import type { FormActionState } from "@/lib/action-state";
import { settlePayment, startPayment } from "@/lib/collect";
import { AppError } from "@/lib/errors";
import { paymentMode, verifyPaymentSignature } from "@/lib/payments";
import { runAction } from "@/lib/run-action";
import { deleteStored, saveDocumentFile } from "@/lib/storage";
import { requireChange } from "@/lib/tenant-context";
import { billingDetailsSchema, choosePlanSchema, documentSchema, flattenZodErrors } from "@/lib/validation";

// Paying us must work exactly when nothing else does.
const requireOwner = (slug: string) => requireChange(slug, "administer", { whenUnpaid: true });
const refresh = (slug: string) => revalidatePath(`/${slug}`, "layout");

export async function saveBillingAction(slug: string, _prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const parsed = billingDetailsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  return runAction(async () => {
    const { tenant } = await requireOwner(slug);
    await saveBillingDetails(tenant.id, parsed.data);
    refresh(slug);
  });
}

export async function choosePlanAction(slug: string, _prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const parsed = choosePlanSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Choose a plan" };
  return runAction(async () => {
    const { tenant } = await requireOwner(slug);
    await choosePlan(tenant.id, parsed.data.planId, parsed.data.interval);
    refresh(slug);
  });
}

export async function cancelPlanAction(slug: string): Promise<FormActionState> {
  return runAction(async () => {
    const { tenant } = await requireOwner(slug);
    await cancelSubscription(tenant.id);
    refresh(slug);
  });
}

export async function stopAutopayAction(slug: string): Promise<FormActionState> {
  return runAction(async () => {
    const { tenant } = await requireOwner(slug);
    await stopAutopay(tenant.id);
    refresh(slug);
  });
}

export type StartedPayment = Awaited<ReturnType<typeof startPayment>> & { email: string; contact: string; name: string };

export async function startPaymentAction(slug: string, autopay: boolean): Promise<{ error?: string; payment?: StartedPayment }> {
  let payment: StartedPayment | undefined;
  const result = await runAction(async () => {
    const { tenant } = await requireOwner(slug);
    const invoice = await getOpenInvoice(tenant.id);
    if (!invoice) throw new AppError("There is nothing to pay. Load the page again");
    const contact = tenant.phone ?? "";
    payment = {
      ...(await startPayment(invoice, { autopay: autopay === true, contact })),
      email: invoice.buyer.email!,
      contact,
      name: invoice.seller.name,
    };
  });
  return { error: result.error, payment };
}

/** The payment window reports success here. The signature proves it came from Razorpay, which is then asked again. */
export async function finishPaymentAction(
  slug: string,
  input: { orderId: string; paymentId: string; signature: string },
): Promise<FormActionState> {
  return runAction(async () => {
    await requireOwner(slug);
    const { orderId, paymentId, signature } = input;
    if (![orderId, paymentId, signature].every((v) => typeof v === "string") || !verifyPaymentSignature(input)) {
      throw new AppError("This payment could not be confirmed. If money was taken, it is matched within a few minutes");
    }
    try {
      await settlePayment(paymentId);
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError("Your payment arrived but is not confirmed yet. Load this page again in a few minutes");
    }
    refresh(slug);
  });
}

/** Only on a developer's computer without Razorpay keys. */
export async function testPaymentAction(slug: string, _prev: FormActionState, formData: FormData): Promise<FormActionState> {
  return runAction(async () => {
    if (paymentMode() !== "test") throw new AppError("Test payments are switched off");
    const { tenant } = await requireOwner(slug);
    const open = await getOpenInvoice(tenant.id);
    const invoice = open && (await getInvoice(open.id, tenant.id));
    if (!invoice) throw new AppError("There is nothing to pay");
    const autopay = formData.get("autopay") === "on" ? { customer: "test", token: "test" } : undefined;
    await payInvoice(invoice.id, { method: "test", reference: "test payment", autopay });
    refresh(slug);
  });
}

export async function uploadDocumentAction(slug: string, _prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const parsed = documentSchema.safeParse({
    kind: formData.get("kind"),
    number: formData.get("number"),
    expiresOn: formData.get("expiresOn") ?? "",
  });
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a file" };
  return runAction(async () => {
    const { tenant } = await requireOwner(slug);
    let stored;
    try {
      stored = await saveDocumentFile(tenant.id, file);
    } catch (err) {
      throw new AppError(err instanceof Error ? err.message : "The file could not be saved");
    }
    const replaced = await saveDocument(tenant.id, { ...parsed.data, fileKey: stored.key, fileType: stored.type });
    if (replaced) await deleteStored(replaced);
    refresh(slug);
  });
}
