"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  finishPaymentAction,
  startPaymentAction,
  testPaymentAction,
} from "@/app/[tenantSlug]/(customer)/orders/[orderId]/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { openRazorpay } from "@/lib/razorpay-window";

export function PayOnline({
  tenantSlug,
  orderId,
  mode,
  amount,
  name,
  phone,
}: {
  tenantSlug: string;
  orderId: string;
  mode: "razorpay" | "test";
  amount: string;
  name: string;
  phone: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();

  if (mode === "test") {
    return <ActionForm action={testPaymentAction.bind(null, tenantSlug, orderId)} submit={`Pay ${amount} (test, no real money)`} />;
  }

  async function pay() {
    setBusy(true);
    setMessage(undefined);
    try {
      const { error, payment } = await startPaymentAction(tenantSlug, orderId);
      if (!payment) return setMessage(error ?? "Please try again");
      await openRazorpay({
        key: payment.keyId,
        order_id: payment.providerOrderId,
        amount: payment.paise,
        currency: "INR",
        name,
        prefill: { contact: phone },
        handler: async (done: { razorpay_payment_id: string }) => {
          const result = await finishPaymentAction(tenantSlug, orderId, done.razorpay_payment_id).catch(() => ({
            error: "Your payment is being checked. This page updates by itself in a few minutes.",
          }));
          setMessage(result?.error);
          router.refresh();
        },
      });
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Please try again");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button type="button" size="lg" onClick={pay} disabled={busy}>
        {busy ? "Please wait..." : `Pay ${amount} now`}
      </Button>
      {message && (
        <p role="alert" className="text-red-700">
          {message}
        </p>
      )}
    </>
  );
}
