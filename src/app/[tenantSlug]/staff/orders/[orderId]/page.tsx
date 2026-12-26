import Link from "next/link";
import QRCode from "qrcode";
import {
  cancelOrderAction,
  discountAction,
  issueBillAction,
  moveItems,
  paymentAction,
  refundAction,
  refundOnlineAction,
  removeDiscount,
  setGuestAction,
  usePointsAction,
  reversePaymentAction,
  voidBillAction,
  voidItemAction,
} from "@/app/[tenantSlug]/staff/actions";
import { loadStaffOrder } from "@/app/[tenantSlug]/staff/orders/[orderId]/load-order";
import { AutoRefresh } from "@/components/auto-refresh";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DetailsPanel } from "@/components/ui/details-panel";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { StatusBadge } from "@/components/ui/status-badge";
import { getBillsForOrder, getPaymentsForOrder } from "@/db/queries/billing";
import { getTicketsForOrder } from "@/db/queries/kitchen";
import { getReturnedPayments, guestPaymentMode } from "@/db/queries/guest-payments";
import { getPoints, pointsFor, usablePoints } from "@/db/queries/loyalty";
import { getOpenShift } from "@/db/queries/shifts";
import { db } from "@/db";
import { siteUrl } from "@/lib/mail";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { fromPaise, toPaise } from "@/lib/money";
import { ALL_METHOD_LABELS, METHOD_LABELS, orderLabel, paymentStatusInfo, shortId } from "@/lib/order-label";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";

const ITEM_BADGE = {
  queued: { text: "Waiting", color: "bg-amber-100 text-amber-800" },
  preparing: { text: "Cooking", color: "bg-blue-100 text-blue-800" },
  ready: { text: "Ready", color: "bg-emerald-600 text-white" },
  served: { text: "Served", color: "bg-slate-100 text-slate-600" },
  voided: { text: "Removed", color: "bg-red-100 text-red-800" },
};

const methodOptions = Object.entries(METHOD_LABELS).map(([value, label]) => (
  <option key={value} value={value}>
    {label}
  </option>
));

export default async function StaffOrderPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; orderId: string }>;
}) {
  const { tenantSlug, orderId } = await params;
  const { tenant, role, outlet, order, items, bill } = await loadStaffOrder(tenantSlug, orderId);
  const [payments, allBills, tickets, open, payMode, returned, points] = await Promise.all([
    getPaymentsForOrder(orderId),
    getBillsForOrder(orderId),
    getTicketsForOrder(orderId),
    getOpenShift(outlet.id),
    guestPaymentMode(tenant.id),
    getReturnedPayments(orderId),
    order.guestPhone ? getPoints(db, tenant.id, order.guestPhone) : 0,
  ]);

  const base = `/${tenantSlug}/staff`;
  const target = [tenantSlug, outlet.id, orderId] as const;
  const money = (amount: string | number) => formatCurrency(amount, tenant.currency);
  const canPay = can(role, "takePayment");
  const canAdjust = can(role, "adjust");
  const isOpen = order.status !== "completed" && order.status !== "cancelled";
  const editable = isOpen && !bill && !order.dispatchedAt;
  const waiting = items.some((i) => i.status === "queued");
  const cooking = items.some((i) => i.status === "queued" || i.status === "preparing");
  const ready = items.some((i) => i.status === "ready");

  const sumOf = (kind: string, of?: string) =>
    payments
      .filter((p) => p.payment.kind === kind && (!of || p.payment.originalPaymentId === of))
      .reduce((sum, p) => sum + toPaise(p.payment.amount), 0);
  const received = sumOf("payment") - sumOf("reversal");
  const refunded = sumOf("refund");
  const due = bill && order.status !== "cancelled" ? toPaise(bill.total) - received : 0;

  const toPay = order.status === "cancelled" ? 0 : toPaise(order.total) - received;
  // The guest scans it and pays on their own phone.
  const payCode =
    canPay && payMode !== "off" && toPay >= 100 ? await QRCode.toString(siteUrl(`/${tenantSlug}/orders/${orderId}`), { type: "svg", margin: 1 }) : null;

  return (
    <div className="flex flex-col gap-6">
      {isOpen && <AutoRefresh />}
      <PageHeader
        title={orderLabel(order)}
        description={[
          shortId(order.id),
          outlet.name,
          formatDateTime(order.createdAt, tenant.timezone),
          order.guestCount && `${order.guestCount} guests`,
          order.guestPhone,
          order.deliveryAddress && `${order.deliveryAddress} (${order.deliveryArea})`,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            <StatusBadge status={order.status} />
            <Badge className={paymentStatusInfo(order.paymentStatus).color}>
              {paymentStatusInfo(order.paymentStatus).text}
            </Badge>
          </>
        }
      />
      {returned.map((r) => (
        <p key={r.id} className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-900">
          {money(r.amount)} arrived online but was not due any more. {r.status === "returned" ? "It was given back to the guest." : "It is being given back to the guest."}
          {r.lastError && ` Not done yet: ${r.lastError}`}
        </p>
      ))}
      {order.cancelReason && <p className="text-sm text-red-700">Cancelled: {order.cancelReason}</p>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>Items</CardTitle>
            <div className="flex flex-wrap gap-2">
              {can(role, "cook") && waiting && (
                <ActionForm
                  action={moveItems.bind(null, ...target, "preparing", {})}
                  submit="Start cooking"
                  variant="outline"
                  size="sm"
                />
              )}
              {can(role, "cook") && cooking && (
                <ActionForm
                  action={moveItems.bind(null, ...target, "ready", {})}
                  submit="All ready"
                  variant="outline"
                  size="sm"
                />
              )}
              {order.orderType === "delivery" && isOpen && (
                <Link href={`${base}/deliveries`} className={buttonVariants(ready ? "primary" : "outline", "sm")}>
                  Deliveries
                </Link>
              )}
              {ready && order.orderType !== "delivery" && (
                <ActionForm
                  action={moveItems.bind(null, ...target, "served", {})}
                  submit={order.orderType === "takeaway" ? "Handed over" : "Served"}
                  size="sm"
                />
              )}
              {editable && (
                <Link href={`${base}/orders/${orderId}/add`} className={buttonVariants("primary", "sm")}>
                  Add items
                </Link>
              )}
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <ul className="flex flex-col divide-y divide-slate-100 text-sm">
              {items.map((item) => {
                const voided = item.status === "voided";
                return (
                  <li key={item.id} className="flex flex-col gap-2 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className={cn("min-w-0", voided && "text-slate-400 line-through")}>
                        <p className="font-medium">
                          {item.quantity} × {item.nameSnapshot}
                        </p>
                        {item.modifiers.length > 0 && (
                          <p className="text-xs">{item.modifiers.map((m) => m.name).join(", ")}</p>
                        )}
                        {item.note && <p className="text-xs text-amber-700">{item.note}</p>}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge className={ITEM_BADGE[item.status].color}>{ITEM_BADGE[item.status].text}</Badge>
                        {!voided && (
                          <span className="w-20 text-right">
                            {money(fromPaise(toPaise(item.priceSnapshot) * item.quantity))}
                          </span>
                        )}
                      </div>
                    </div>
                    {voided && item.voidReason && <p className="text-xs text-slate-500">Reason: {item.voidReason}</p>}
                    {canAdjust && editable && !voided && (
                      <DetailsPanel label="Remove">
                        <ActionForm
                          action={voidItemAction.bind(null, ...target, item.id)}
                          submit="Remove item"
                          variant="destructive"
                          size="sm"
                        >
                          <div className="grid grid-cols-[5rem_1fr] gap-2">
                            <Input
                              name="quantity"
                              type="number"
                              min={1}
                              max={item.quantity}
                              defaultValue={item.quantity}
                              aria-label="Quantity to remove"
                            />
                            <Input name="reason" placeholder="Reason" aria-label="Reason" required />
                          </div>
                        </ActionForm>
                      </DetailsPanel>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap gap-2 text-xs">
              {tickets.map((t) => (
                <Link key={t.id} href={`${base}/tickets/${t.id}`} className="text-accent underline">
                  {t.kind === "cancel" ? "Cancel ticket" : "Kitchen ticket"} {t.number}
                </Link>
              ))}
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>{bill ? `Bill ${bill.billNumber}` : "Total so far"}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <Line label="Subtotal" value={money(order.subtotal)} />
              {Number(order.discount) > 0 && (
                <Line label={`Discount (${order.discountReason})`} value={`−${money(order.discount)}`} />
              )}
              {Number(order.deliveryCharge) > 0 && <Line label="Delivery" value={money(order.deliveryCharge)} />}
              <Line label={order.pricesIncludeTax ? "Tax (included in prices)" : "Tax"} value={money(order.tax)} />
              {Number(order.roundOff) !== 0 && <Line label="Round off" value={money(order.roundOff)} />}
              <Line label="Total" value={money(order.total)} strong />
              {bill && received > 0 && <Line label="Received" value={money(fromPaise(received))} />}
              {refunded > 0 && <Line label="Refunded" value={`−${money(fromPaise(refunded))}`} />}
              {due > 0 && <Line label="Still to pay" value={money(fromPaise(due))} strong />}
              {bill && (
                <Link href={`${base}/bills/${bill.id}`} className={buttonVariants("outline", "md")}>
                  Print bill
                </Link>
              )}

              {canPay && editable && (
                <div>
                  <DetailsPanel label={order.discountType ? "Change discount" : "Give a discount"}>
                    <ActionForm action={discountAction.bind(null, ...target)} submit="Apply discount" size="sm">
                      <div className="grid grid-cols-2 gap-2">
                        <Input name="value" inputMode="decimal" placeholder="Amount" aria-label="Discount" required />
                        <Select name="type" aria-label="Discount type" defaultValue="percent">
                          <option value="percent">%</option>
                          <option value="amount">₹</option>
                        </Select>
                      </div>
                      <Input name="reason" placeholder="Reason" aria-label="Reason for discount" required />
                    </ActionForm>
                    {order.discountType && (
                      <ActionForm
                        action={removeDiscount.bind(null, ...target)}
                        submit="Remove discount"
                        variant="ghost"
                        size="sm"
                        className="mt-2"
                      />
                    )}
                  </DetailsPanel>
                </div>
              )}
              {/* Also offered on finished orders from before bills existed. */}
              {canPay && !bill && order.status !== "cancelled" && received === 0 && (
                <ActionForm action={issueBillAction.bind(null, ...target)} submit="Make bill" size="lg">
                  <DetailsPanel label="Customer details for the bill (optional)">
                    <div className="flex flex-col gap-2">
                      <Input name="name" placeholder="Customer name" aria-label="Customer name" defaultValue={order.guestName ?? ""} />
                      <Input name="gstin" placeholder="Customer GSTIN" aria-label="Customer GSTIN" />
                    </div>
                  </DetailsPanel>
                </ActionForm>
              )}
            </CardContent>
          </Card>

          {isOpen && (
            <Card>
              <CardHeader>
                <CardTitle>Guest</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                {order.guestPhone && (
                  <p>
                    {[order.guestName, order.guestPhone].filter(Boolean).join(", ")}
                    {(points !== 0 || order.loyaltyEarn > 0) && (
                      <>
                        {" "}
                        has <strong>{points} points</strong>
                      </>
                    )}
                  </p>
                )}
                {order.loyaltyEarn > 0 && (
                  <p className="text-xs text-slate-500">
                    {order.guestPhone
                      ? `This order gives ${pointsFor(toPaise(order.total), order.loyaltyEarn)} points once it is paid.`
                      : "Enter the phone number before payment to give points."}
                  </p>
                )}
                {canPay && editable && order.loyaltyPoints > 0 && (
                  <ActionForm action={usePointsAction.bind(null, ...target)} submit={`Do not use the ${order.loyaltyPoints} points`} variant="outline" size="sm">
                    <input type="hidden" name="points" value={0} />
                  </ActionForm>
                )}
                {canPay && editable && !order.discountType && usablePoints(tenant, points, order.subtotal) > 0 && (
                  <ActionForm action={usePointsAction.bind(null, ...target)} submit="Use points" variant="outline" size="sm">
                    <FormField label={`Points to use (one is worth ${money(tenant.loyaltyPointValue)})`} htmlFor="points">
                      <Input id="points" name="points" inputMode="numeric" defaultValue={usablePoints(tenant, points, order.subtotal)} required />
                    </FormField>
                  </ActionForm>
                )}
                {!order.customerId && (
                  <DetailsPanel label={order.guestPhone ? "Change guest" : "Add name and phone"}>
                    <ActionForm action={setGuestAction.bind(null, ...target)} submit="Save guest" size="sm">
                      <Input name="name" placeholder="Name" aria-label="Guest name" defaultValue={order.guestName ?? ""} />
                      <Input name="phone" inputMode="tel" placeholder="Phone number" aria-label="Guest phone" defaultValue={order.guestPhone ?? ""} />
                    </ActionForm>
                  </DetailsPanel>
                )}
              </CardContent>
            </Card>
          )}

          {canPay && due > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Take payment</CardTitle>
              </CardHeader>
              <CardContent>
                {open ? (
                  // Remounting on a new balance puts the new amount in the box.
                  <ActionForm key={due} action={paymentAction.bind(null, ...target)} submit="Record payment" size="lg">
                    <FormField label="Amount" htmlFor="amount">
                      <Input id="amount" name="amount" inputMode="decimal" defaultValue={fromPaise(due)} required />
                    </FormField>
                    <FormField label="Paid by" htmlFor="method">
                      <Select id="method" name="method" defaultValue="cash">
                        {methodOptions}
                      </Select>
                    </FormField>
                    <FormField label="Reference (optional)" htmlFor="reference">
                      <Input id="reference" name="reference" placeholder="UPI or card reference" />
                    </FormField>
                  </ActionForm>
                ) : (
                  <p className="text-sm text-slate-600">
                    Open a shift before taking payments.{" "}
                    <Link href={`${base}/shift`} className="font-medium text-accent underline">
                      Go to cash shift
                    </Link>
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          {payCode && (
            <DetailsPanel label="Guest pays by phone">
              {/* Made on our own server from our own address. */}
              <div className="mx-auto w-44" dangerouslySetInnerHTML={{ __html: payCode }} />
              <p className="mt-2 text-center text-xs text-slate-500">
                The guest scans this, sees the order and pays {money(fromPaise(toPay))} online. This page then updates by itself.
              </p>
            </DetailsPanel>
          )}

          {payments.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Payments</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                {payments.map(({ payment, receivedByName }) => {
                  const undone = sumOf("reversal", payment.id) > 0;
                  const left = toPaise(payment.amount) - sumOf("refund", payment.id);
                  const active = payment.kind === "payment" && !undone && left > 0;
                  const label = { payment: "Received", reversal: "Undone", refund: "Refund" }[payment.kind];
                  return (
                    <div key={payment.id} className="flex flex-col gap-2 border-b border-slate-100 pb-3 last:border-0">
                      <div className="flex justify-between gap-2">
                        <span className={cn(undone && "text-slate-400 line-through")}>
                          {label} · {ALL_METHOD_LABELS[payment.method]}
                        </span>
                        <span>
                          {payment.kind === "payment" ? "" : "−"}
                          {money(payment.amount)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {[
                          formatDateTime(payment.createdAt, tenant.timezone),
                          payment.method === "online" ? null : receivedByName,
                          payment.reference,
                          payment.reason,
                          payment.creditNoteNumber && `Credit note ${payment.creditNoteNumber}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      {canAdjust && payment.method === "online" && active && bill && (
                        <DetailsPanel label="Give money back">
                          <ActionForm
                            action={refundOnlineAction.bind(null, ...target, payment.id)}
                            submit="Refund online"
                            variant="destructive"
                            size="sm"
                            confirm="Give this money back to the guest? This cannot be undone."
                          >
                            <p className="text-xs text-slate-500">
                              It goes back the way it was paid and usually arrives within 5 to 7 working days.
                            </p>
                            <input type="hidden" name="left" value={fromPaise(left)} />
                            <Input name="amount" inputMode="decimal" defaultValue={fromPaise(left)} aria-label="Refund amount" required />
                            <Input name="reason" placeholder="Reason" aria-label="Reason for refund" required />
                          </ActionForm>
                        </DetailsPanel>
                      )}
                      {canAdjust && open && active && payment.shiftId === open.shift.id && left === toPaise(payment.amount) && (
                        <DetailsPanel label="Entered wrongly?">
                          <ActionForm
                            action={reversePaymentAction.bind(null, ...target, payment.id)}
                            submit="Undo this payment"
                            variant="destructive"
                            size="sm"
                          >
                            <p className="text-xs text-slate-500">
                              Use this only for typing mistakes. The bill will be due again.
                            </p>
                            <Input name="reason" placeholder="Reason" aria-label="Reason" required />
                          </ActionForm>
                        </DetailsPanel>
                      )}
                      {canAdjust && open && active && payment.method !== "online" && bill && due <= 0 && (
                        <DetailsPanel label="Give money back">
                          <ActionForm
                            action={refundAction.bind(null, ...target, payment.id)}
                            submit="Refund customer"
                            variant="destructive"
                            size="sm"
                            confirm="Give this money back to the customer? This cannot be undone."
                          >
                            <div className="grid grid-cols-2 gap-2">
                              <Input
                                name="amount"
                                inputMode="decimal"
                                defaultValue={fromPaise(left)}
                                aria-label="Refund amount"
                                required
                              />
                              <Select name="method" defaultValue={payment.method} aria-label="Refund by">
                                {methodOptions}
                              </Select>
                            </div>
                            <Input name="reason" placeholder="Reason" aria-label="Reason for refund" required />
                          </ActionForm>
                        </DetailsPanel>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}

          {canAdjust && (
            <div className="flex flex-col gap-2">
              {bill && received === 0 && isOpen && (
                <DetailsPanel label="Void this bill to change the order">
                  <ActionForm
                    action={voidBillAction.bind(null, ...target)}
                    submit="Void bill"
                    variant="destructive"
                    size="sm"
                  >
                    <Input name="reason" placeholder="Reason" aria-label="Reason for voiding" required />
                  </ActionForm>
                </DetailsPanel>
              )}
              {isOpen && received <= refunded && (!bill || received > 0) && (
                <DetailsPanel label="Cancel the whole order">
                  <ActionForm
                    action={cancelOrderAction.bind(null, ...target)}
                    submit="Cancel order"
                    variant="destructive"
                    size="sm"
                  >
                    <Input name="reason" placeholder="Reason" aria-label="Reason for cancelling" required />
                  </ActionForm>
                </DetailsPanel>
              )}
            </div>
          )}

          {allBills.some((b) => b.voidedAt) && (
            <div className="text-xs text-slate-500">
              {allBills
                .filter((b) => b.voidedAt)
                .map((b) => (
                  <p key={b.id}>
                    <Link href={`${base}/bills/${b.id}`} className="underline">
                      {b.billNumber}
                    </Link>{" "}
                    voided: {b.voidReason}
                  </p>
                ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-3", strong ? "text-base font-semibold text-slate-900" : "text-slate-600")}>
      <span>{label}</span>
      <span className="whitespace-nowrap">{value}</span>
    </div>
  );
}
