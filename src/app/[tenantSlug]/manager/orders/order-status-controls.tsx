"use client";

import { advanceStatus, cancelOrder } from "@/app/[tenantSlug]/manager/orders/actions";
import { SubmitButton } from "@/components/ui/submit-button";

const NEXT_STATUS: Record<string, "preparing" | "ready" | "completed"> = {
  pending: "preparing",
  preparing: "ready",
  ready: "completed",
};

export function OrderStatusControls({
  tenantSlug,
  orderId,
  status,
}: {
  tenantSlug: string;
  orderId: string;
  status: string;
}) {
  const next = NEXT_STATUS[status];
  const isTerminal = status === "completed" || status === "cancelled";

  if (isTerminal) return null;

  return (
    <div className="flex justify-end gap-2">
      {next && (
        <form action={advanceStatus.bind(null, tenantSlug, orderId, next)}>
          <SubmitButton size="sm" className="capitalize">
            Mark {next}
          </SubmitButton>
        </form>
      )}
      <form action={cancelOrder.bind(null, tenantSlug, orderId)}>
        <SubmitButton variant="ghost" size="sm">
          Cancel
        </SubmitButton>
      </form>
    </div>
  );
}
