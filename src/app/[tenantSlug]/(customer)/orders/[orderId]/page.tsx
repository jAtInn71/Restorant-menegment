import { notFound } from "next/navigation";
import Link from "next/link";
import { getTenantBySlug } from "@/lib/tenant-context";
import { getOrderById } from "@/db/queries/orders";
import { StatusBadge } from "@/components/ui/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AutoRefresh } from "@/components/auto-refresh";
import { fromPaise, toPaise } from "@/lib/money";
import { shortId } from "@/lib/order-label";

const STEPS = ["pending", "preparing", "ready", "completed"] as const;

export default async function OrderTrackingPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; orderId: string }>;
}) {
  const { tenantSlug, orderId } = await params;
  const tenant = await getTenantBySlug(tenantSlug);
  if (!tenant) return null;

  const result = await getOrderById(tenant.id, orderId);
  if (!result) notFound();
  const { order, bill } = result;
  const items = result.items.filter((i) => i.status !== "voided");

  const isTerminal = order.status === "completed" || order.status === "cancelled";
  const currentStepIndex = STEPS.indexOf(order.status as (typeof STEPS)[number]);

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6">
      {!isTerminal && <AutoRefresh />}
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>Order {shortId(order.id)}</CardTitle>
          <StatusBadge status={order.status} />
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {order.status === "cancelled" ? (
            <p className="text-sm text-red-600">This order was cancelled.</p>
          ) : (
            <div>
              <div className="flex items-center">
                {STEPS.map((step, i) => (
                  <div key={step} className="contents">
                    <div className={cn("h-3 w-3 shrink-0 rounded-full", i <= currentStepIndex ? "bg-accent" : "bg-slate-200")} />
                    {i < STEPS.length - 1 && (
                      <div className={cn("h-0.5 flex-1", i < currentStepIndex ? "bg-accent" : "bg-slate-200")} />
                    )}
                  </div>
                ))}
              </div>
              <div className="mt-1 flex justify-between text-xs capitalize text-slate-500">
                {STEPS.map((step) => (
                  <span key={step}>{step}</span>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col divide-y divide-slate-100 text-sm">
            {items.map((item) => (
              <div key={item.id} className="flex justify-between py-2">
                <span>
                  {item.quantity} × {item.nameSnapshot}
                  {item.modifiers.length > 0 && (
                    <span className="block text-xs text-slate-500">{item.modifiers.map((m) => m.name).join(", ")}</span>
                  )}
                  {item.note && <span className="block text-xs text-amber-700">{item.note}</span>}
                </span>
                <span>{formatCurrency(fromPaise(toPaise(item.priceSnapshot) * item.quantity), tenant.currency)}</span>
              </div>
            ))}
          </div>

          <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-semibold text-slate-900">
            <span>Total</span>
            <span>{formatCurrency(order.total, tenant.currency)}</span>
          </div>

          <p className="text-xs text-slate-400">Placed {formatDateTime(order.createdAt, tenant.timezone)}</p>

          {(order.paymentStatus === "pending" || order.paymentStatus === "partial") && order.status !== "cancelled" && (
            <p className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-800">
              Payment pending — please pay at the counter.
            </p>
          )}

          <Link href={`/${tenantSlug}/orders/${order.id}/bill`} className={buttonVariants("outline", "md")}>
            {bill ? "View bill" : "View summary"}
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
