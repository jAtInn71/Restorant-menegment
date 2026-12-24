"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  finishPaymentAction,
  startPaymentAction,
  testPaymentAction,
} from "@/app/[tenantSlug]/owner/subscription/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";

type RazorpayWindow = {
  Razorpay?: new (options: Record<string, unknown>) => { open: () => void; on: (event: string, handler: () => void) => void };
};

function loadRazorpay() {
  return new Promise<void>((resolve, reject) => {
    if ((window as RazorpayWindow).Razorpay) return resolve();
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error("The payment window could not be loaded"));
    };
    document.body.append(script);
  });
}

const Autopay = (props: { checked?: boolean; onChange?: (checked: boolean) => void }) => (
  <label className="flex items-start gap-2 text-sm text-slate-700">
    <input
      type="checkbox"
      name="autopay"
      className="mt-0.5 h-4 w-4"
      {...(props.onChange ? { checked: props.checked, onChange: (e) => props.onChange!(e.target.checked) } : {})}
    />
    Pay the next invoices automatically. You are told before each payment and can stop at any time.
  </label>
);

export function PayBox({ slug, mode, amount, bankDetails }: { slug: string; mode: "razorpay" | "test" | "off"; amount: string; bankDetails: string | null }) {
  const router = useRouter();
  const [autopay, setAutopay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();

  async function pay() {
    setBusy(true);
    setMessage(undefined);
    try {
      const { error, payment } = await startPaymentAction(slug, autopay);
      if (!payment) return setMessage(error ?? "Please try again");
      await loadRazorpay();
      const checkout = new (window as RazorpayWindow).Razorpay!({
        key: payment.keyId,
        order_id: payment.orderId,
        amount: payment.paise,
        currency: "INR",
        name: payment.name,
        prefill: { email: payment.email, contact: payment.contact },
        ...(payment.customer ? { customer_id: payment.customer, recurring: "1" } : {}),
        handler: async (done: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => {
          const result = await finishPaymentAction(slug, {
            paymentId: done.razorpay_payment_id,
            orderId: done.razorpay_order_id,
            signature: done.razorpay_signature,
          }).catch(() => ({ error: "Your payment is being checked. Load this page again in a few minutes." }));
          setMessage(result?.error);
          router.refresh();
        },
      });
      checkout.open();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Please try again");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {mode === "razorpay" && (
        <>
          <Autopay checked={autopay} onChange={setAutopay} />
          <Button type="button" onClick={pay} disabled={busy} className="self-start">
            {busy ? "Please wait..." : `Pay ${amount}`}
          </Button>
        </>
      )}
      {mode === "test" && (
        <ActionForm action={testPaymentAction.bind(null, slug)} submit={`Pay ${amount} (test, no real money)`}>
          <Autopay />
        </ActionForm>
      )}
      {message && (
        <p role="alert" className="text-sm text-red-600">
          {message}
        </p>
      )}
      {bankDetails ? (
        <div className="text-sm text-slate-600">
          <p className="font-medium text-slate-900">{mode === "off" ? "Pay by bank transfer" : "Or pay by bank transfer"}</p>
          <p className="whitespace-pre-line">{bankDetails}</p>
          <p>Write the name of your restaurant with it. We confirm it by hand, usually within one working day.</p>
        </div>
      ) : (
        mode === "off" && <p className="text-sm text-slate-600">Online payment is not ready yet. Please contact us through Help.</p>
      )}
    </div>
  );
}
