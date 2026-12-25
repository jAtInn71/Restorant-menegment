import { notFound } from "next/navigation";
import Link from "next/link";
import { getTenantBySlug } from "@/lib/tenant-context";
import { PayOnline } from "@/app/[tenantSlug]/(customer)/orders/[orderId]/pay-online";
import { db } from "@/db";
import { getReturnedPayments, guestPaymentMode } from "@/db/queries/guest-payments";
import { getOrderById, getOrderMoney, type Order } from "@/db/queries/orders";
import { StatusBadge } from "@/components/ui/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AutoRefresh } from "@/components/auto-refresh";
import { fromPaise, toPaise } from "@/lib/money";
import { shortId } from "@/lib/order-label";

/** What the guest sees happen, and how far this order is. */
function progress(order: Order) {
  const cooked = ["pending", "preparing", "ready", "completed"].indexOf(order.status);
  if (order.orderType !== "delivery") return { steps: ["Received", "Preparing", "Ready", "Done"], at: cooked };
  return {
    steps: ["Received", "Preparing", "On the way", "Delivered"],
    at: order.deliveredAt ? 3 : order.dispatchedAt ? 2 : Math.min(cooked, 1),
  };
}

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
  const { steps, at } = progress(order);
  const [{ received }, returned, mode] = [
    await getOrderMoney(db, order.id),
    await getReturnedPayments(order.id),
    await guestPaymentMode(tenant.id),
  ];
  const due = order.status === "cancelled" ? 0 : Math.max(toPaise(order.total) - received, 0);
  const money = (amount: string) => formatCurrency(amount, tenant.currency);

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6">
      {!isTerminal && <AutoRefresh />}
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle>Order {shortId(order.id)}</CardTitle>
            <p className="text-sm text-slate-500">
              {order.orderType === "delivery"
                ? `Delivery to ${order.deliveryAddress}`
                : order.orderType === "takeaway"
                  ? "You pick it up"
                  : order.tableNumber && `Table ${order.tableNumber}`}
            </p>
          </div>
          <StatusBadge status={order.status} />
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {order.status === "cancelled" ? (
            <p className="text-sm text-red-600">This order was cancelled.</p>
          ) : (
            <div>
              <div className="flex items-center">
                {steps.map((step, i) => (
                  <div key={step} className="contents">
                    <div className={cn("h-3 w-3 shrink-0 rounded-full", i <= at ? "bg-accent" : "bg-slate-200")} />
                    {i < steps.length - 1 && (
                      <div className={cn("h-0.5 flex-1", i < at ? "bg-accent" : "bg-slate-200")} />
                    )}
                  </div>
                ))}
              </div>
              <div className="mt-1 flex justify-between text-xs text-slate-500">
                {steps.map((step) => (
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

          {Number(order.deliveryCharge) > 0 && (
            <div className="flex justify-between text-sm text-slate-600">
              <span>Delivery</span>
              <span>{money(order.deliveryCharge)}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-semibold text-slate-900">
            <span>Total</span>
            <span>{formatCurrency(order.total, tenant.currency)}</span>
          </div>

          <p className="text-xs text-slate-400">Placed {formatDateTime(order.createdAt, tenant.timezone)}</p>

          {returned.map((r) => (
            <p key={r.id} className="rounded-[var(--radius-md)] bg-blue-50 p-3 text-sm text-blue-900">
              Your payment of {money(r.amount)} was not needed any more.{" "}
              {r.status === "returned" ? "We sent it back. It arrives within 5 to 7 working days." : "We are sending it back to you."}
            </p>
          ))}
          {order.paymentStatus === "refunded" ? (
            <p className="rounded-[var(--radius-md)] bg-blue-50 p-3 text-sm text-blue-900">Your money was given back.</p>
          ) : due > 0 ? (
            <div className="flex flex-col gap-3 rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-900">
              <p>
                {received > 0 ? `Still to pay: ${money(fromPaise(due))}. ` : "Not paid yet. "}
                {mode === "off" || due < 100
                  ? order.orderType === "delivery"
                    ? "Please pay the driver."
                    : "Please pay at the counter."
                  : order.orderType === "delivery"
                    ? "Pay now, or pay the driver."
                    : "Pay now, or pay at the counter."}
              </p>
              {mode !== "off" && due >= 100 && (
                <PayOnline
                  tenantSlug={tenantSlug}
                  orderId={order.id}
                  mode={mode}
                  amount={money(fromPaise(due))}
                  name={tenant.name}
                  phone={order.guestPhone ?? ""}
                />
              )}
            </div>
          ) : (
            received > 0 && <p className="rounded-[var(--radius-md)] bg-emerald-50 p-3 text-sm text-emerald-900">Paid. Thank you!</p>
          )}

          <Link href={`/${tenantSlug}/orders/${order.id}/bill`} className={buttonVariants("outline", "md")}>
            {bill ? "View bill" : "View summary"}
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
