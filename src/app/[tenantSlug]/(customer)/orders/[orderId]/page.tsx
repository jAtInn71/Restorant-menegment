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
import { ActionForm } from "@/components/ui/action-form";
import { usePointsAction } from "@/app/[tenantSlug]/(customer)/orders/[orderId]/actions";
import { getPoints, pointsFor, usablePoints } from "@/db/queries/loyalty";
import { getUser } from "@/db/queries/users";
import { auth } from "@/lib/auth";
import type { Text } from "@/lib/i18n";
import { getText } from "@/lib/language";
import { channelFor } from "@/lib/messaging";
import { fromPaise, toPaise } from "@/lib/money";
import { shortId } from "@/lib/order-label";

/** What the guest sees happen, and how far this order is. */
function progress(order: Order): { steps: Text[]; at: number } {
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

  const { t, any, locale } = await getText();

  // A balance is only shown to somebody who proved that the number is theirs, never to everybody with the link.
  const session = await auth();
  const user = session?.user?.id ? await getUser(session.user.id) : null;
  const isOwn = !!user?.phoneVerified && user.phone === order.guestPhone;
  const balance = isOwn ? await getPoints(db, tenant.id, order.guestPhone!) : 0;
  const editable = !isTerminal && !bill && !order.dispatchedAt && received === 0;
  const usable = editable && isOwn && !order.discountType ? usablePoints(tenant, balance, order.subtotal) : 0;
  const worth = Math.min(usable * toPaise(tenant.loyaltyPointValue), toPaise(order.subtotal));

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6">
      {!isTerminal && <AutoRefresh />}
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle>{t("Order {number}", { number: shortId(order.id) })}</CardTitle>
            <p className="text-sm text-slate-500">
              {order.orderType === "delivery"
                ? t("Delivery to {address}", { address: order.deliveryAddress ?? "" })
                : order.orderType === "takeaway"
                  ? t("You pick it up")
                  : order.tableNumber && t("Table {table}", { table: order.tableNumber.replace(/^table\s+/i, "") })}
            </p>
          </div>
          <StatusBadge status={order.status} say={any} />
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {order.status === "cancelled" ? (
            <p className="text-sm text-red-600">{t("This order was cancelled.")}</p>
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
                  <span key={step}>{t(step)}</span>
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

          {Number(order.discount) > 0 && (
            <div className="flex justify-between text-sm text-slate-600">
              <span>{t("Discount")}</span>
              <span>−{money(order.discount)}</span>
            </div>
          )}
          {Number(order.deliveryCharge) > 0 && (
            <div className="flex justify-between text-sm text-slate-600">
              <span>{t("Delivery")}</span>
              <span>{money(order.deliveryCharge)}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-semibold text-slate-900">
            <span>{t("Total")}</span>
            <span>{formatCurrency(order.total, tenant.currency)}</span>
          </div>

          <p className="text-xs text-slate-400">{t("Placed {time}", { time: formatDateTime(order.createdAt, tenant.timezone, locale) })}</p>

          {returned.map((r) => (
            <p key={r.id} className="rounded-[var(--radius-md)] bg-blue-50 p-3 text-sm text-blue-900">
              {t("Your payment of {amount} was not needed any more.", { amount: money(r.amount) })}{" "}
              {r.status === "returned" ? t("We sent it back. It arrives within 5 to 7 working days.") : t("We are sending it back to you.")}
            </p>
          ))}
          {!isTerminal && order.guestPhone && (order.loyaltyEarn > 0 || balance > 0 || order.loyaltyPoints > 0) && (
            <div className="flex flex-col gap-2 rounded-[var(--radius-md)] bg-accent/10 p-3 text-sm text-slate-900">
              {isOwn && <p className="font-medium">{t("You have {points} points.", { points: balance })}</p>}
              {order.loyaltyEarn > 0 && (
                <p>{t("This order gives {points} points once it is paid.", { points: pointsFor(toPaise(order.total), order.loyaltyEarn) })}</p>
              )}
              {order.loyaltyPoints > 0 && <p>{t("You use {points} points on this order.", { points: order.loyaltyPoints })}</p>}
              {usable > 0 && (
                <ActionForm
                  action={usePointsAction.bind(null, tenantSlug, order.id, usable)}
                  submit={t("Use {points} points, {amount} off", { points: usable, amount: money(fromPaise(worth)) })}
                  variant="outline"
                  size="sm"
                />
              )}
              {isOwn && editable && order.loyaltyPoints > 0 && (
                <ActionForm action={usePointsAction.bind(null, tenantSlug, order.id, 0)} submit={t("Do not use points")} variant="ghost" size="sm" />
              )}
              {!session?.user && channelFor("login_code") && (
                <Link href={`/login/phone?callbackUrl=/${tenantSlug}/orders/${order.id}`} className="underline">
                  {t("Log in with this phone number to see and use your points.")}
                </Link>
              )}
            </div>
          )}
          {order.paymentStatus === "refunded" ? (
            <p className="rounded-[var(--radius-md)] bg-blue-50 p-3 text-sm text-blue-900">{t("Your money was given back.")}</p>
          ) : due > 0 ? (
            <div className="flex flex-col gap-3 rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-900">
              <p>
                {received > 0 ? t("Still to pay: {amount}.", { amount: money(fromPaise(due)) }) : t("Not paid yet.")}{" "}
                {mode === "off" || due < 100
                  ? order.orderType === "delivery"
                    ? t("Please pay the driver.")
                    : t("Please pay at the counter.")
                  : order.orderType === "delivery"
                    ? t("Pay now, or pay the driver.")
                    : t("Pay now, or pay at the counter.")}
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
            received > 0 && <p className="rounded-[var(--radius-md)] bg-emerald-50 p-3 text-sm text-emerald-900">{t("Paid. Thank you!")}</p>
          )}

          <Link href={`/${tenantSlug}/orders/${order.id}/bill`} className={buttonVariants("outline", "md")}>
            {bill ? t("View bill") : t("View summary")}
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
