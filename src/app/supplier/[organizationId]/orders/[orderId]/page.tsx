import Link from "next/link";
import { notFound } from "next/navigation";
import {
  answerOrderAction,
  cancelDeliveryAction,
  createBillAction,
  createDeliveryAction,
  rejectOrderAction,
  sendDeliveryAction,
} from "@/app/supplier/[organizationId]/actions";
import { formatPaise, formatPlainDay } from "@/components/supplier-papers";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { DetailsPanel } from "@/components/ui/details-panel";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { db } from "@/db";
import { getDeliveriesOfOrder, getLinesToPack } from "@/db/queries/supplier-deliveries";
import { getBalances, getBillsOfOrder, getOpenAmounts } from "@/db/queries/supplier-money";
import { getSupplierOrder } from "@/db/queries/supplier-orders";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { toPaise } from "@/lib/money";
import { formatQuantity, lineAmount } from "@/lib/stock";
import { canAnswer, canDeliver, DELIVERY_STATUS, networkStatus } from "@/lib/supplier";
import { requireSupplierAccess } from "@/lib/supplier-context";
import { isUuid } from "@/lib/utils";

const plain = (value: string | number) => String(Number(value));

export default async function SupplierOrderPage({ params }: { params: Promise<{ organizationId: string; orderId: string }> }) {
  const { organizationId, orderId } = await params;
  const { organization, base } = await requireSupplierAccess(organizationId);
  const found = isUuid(orderId) ? await getSupplierOrder(organization.id, orderId) : null;
  if (!found) notFound();
  const { order, outlet, connection, lines } = found;
  const [deliveries, toPack, bills, [balance]] = await Promise.all([
    getDeliveriesOfOrder(orderId),
    getLinesToPack(orderId),
    getBillsOfOrder(orderId),
    getBalances(db, [connection.id], orderId),
  ]);
  const open = await getOpenAmounts(deliveries);
  const status = networkStatus(order, "supplier")!;
  const answerable = canAnswer(order) && deliveries.every((d) => d.delivery.status === "cancelled");
  const left = toPack.filter((l) => l.left > 0);
  const overBy = connection.creditLimit === null ? 0 : balance.used + toPaise(order.total) - toPaise(connection.creditLimit);
  const stateOf = (line: (typeof lines)[number]) =>
    line.line.requestedQuantity !== null
      ? `First asked: ${formatQuantity(line.line.requestedQuantity, line.line.unit)} at ${formatCurrency(line.line.requestedPrice!)}`
      : null;

  const answerForm = (
    <ActionForm action={answerOrderAction.bind(null, organization.id, order.id)} submit="Send answer" successMessage="Sent">
      <p className="text-sm text-slate-500">
        Leave everything as it is to accept. Change a quantity or price to offer something else; the restaurant then has to agree. Use 0
        for what you cannot deliver.
      </p>
      {lines.map(({ line, name, code, ownPrice, stockUnit }) => (
        <div key={line.id} role="group" aria-label={name} className="grid grid-cols-2 items-end gap-2 border-b border-slate-100 pb-3 sm:flex">
          <div className="col-span-2 sm:flex-1">
            <p className="text-sm font-medium text-slate-900">
              {name}
              {code && <span className="font-normal text-slate-500"> · {code}</span>}
            </p>
            <p className="text-xs text-slate-500">
              Wants {formatQuantity(line.quantity, line.unit)}
              {line.unit !== stockUnit && ` of ${formatQuantity(line.unitSize, stockUnit)}`} at {formatCurrency(line.price)}
            </p>
            {ownPrice && Number(ownPrice) !== Number(line.price) && (
              <p className="text-xs text-amber-700">Your price for this restaurant is {formatCurrency(ownPrice)}</p>
            )}
          </div>
          <label className="sm:w-28">
            <span className="mb-1 block text-xs text-slate-500">Quantity ({line.unit})</span>
            <Input name={`quantity:${line.id}`} inputMode="decimal" defaultValue={plain(line.offeredQuantity ?? line.quantity)} />
          </label>
          <label className="sm:w-28">
            <span className="mb-1 block text-xs text-slate-500">Price per {line.unit}</span>
            <Input name={`price:${line.id}`} inputMode="decimal" defaultValue={plain(line.offeredPrice ?? line.price)} />
          </label>
        </div>
      ))}
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="You deliver on (optional)" htmlFor="promisedOn">
          <Input id="promisedOn" name="promisedOn" type="date" defaultValue={order.promisedOn ?? order.expectedOn ?? ""} />
        </FormField>
        <FormField label="Note for the restaurant (optional)" htmlFor="note">
          <Input id="note" name="note" defaultValue={order.supplierNote ?? ""} />
        </FormField>
      </div>
      {connection.creditLimit !== null && (
        <div className={`rounded-[var(--radius-md)] p-3 text-sm ${overBy > 0 ? "bg-amber-50 text-amber-900" : "bg-slate-50 text-slate-600"}`}>
          <p>
            Credit limit {formatCurrency(connection.creditLimit)}, used without this order {formatPaise(balance.used)}.
            {overBy > 0 && ` With this order it goes ${formatPaise(overBy)} over.`}
          </p>
          <label className="mt-2 flex items-center gap-2">
            <input type="checkbox" name="overLimit" className="h-4 w-4 rounded border-slate-300" />
            Accept anyway, also over the limit
          </label>
        </div>
      )}
    </ActionForm>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Order ${order.number}`}
        description={`${found.restaurant}, ${outlet.name}`}
        actions={
          <Link href={`${base}/orders`} className={buttonVariants("outline", "sm")}>
            All orders
          </Link>
        }
      />
      <div className="flex flex-col gap-1 text-sm text-slate-700">
        <p className="flex flex-wrap items-center gap-2">
          <Badge className={status.className}>{status.label}</Badge>
          <span className="text-slate-500">
            Came {formatDateTime(order.sentAt!)}
            {order.answeredAt && `, answered ${formatDateTime(order.answeredAt)}${found.answeredByName ? ` by ${found.answeredByName}` : ""}`}
          </span>
        </p>
        <p>
          Deliver to: {[outlet.name, outlet.address, outlet.phone].filter(Boolean).join(" · ")}
          {outlet.gstin && ` · GSTIN ${outlet.gstin}`}
        </p>
        {order.expectedOn && <p>Wanted on: {formatPlainDay(order.expectedOn)}</p>}
        {order.promisedOn && <p>You deliver on: {formatPlainDay(order.promisedOn)}</p>}
        {order.note && <p>Restaurant&apos;s note: {order.note}</p>}
        {order.supplierNote && <p>Your note: {order.supplierNote}</p>}
        {order.closeReason && order.supplierStatus !== "rejected" && <p>Closed by the restaurant: {order.closeReason}</p>}
      </div>

      {answerable && order.supplierStatus === "waiting" ? (
        <Card className="max-w-4xl">
          <CardHeader>
            <CardTitle>Your answer</CardTitle>
          </CardHeader>
          <CardContent>{answerForm}</CardContent>
        </Card>
      ) : (
        <>
          <DataTable
            rowKey={(l) => l.line.id}
            rows={lines}
            columns={[
              {
                header: "Product",
                cell: (l) => (
                  <>
                    {l.name}
                    {stateOf(l) && <p className="text-xs text-slate-500">{stateOf(l)}</p>}
                    {order.supplierStatus === "changed" && l.line.offeredQuantity !== null && (
                      <p className="text-xs text-amber-700">
                        You offer {formatQuantity(l.line.offeredQuantity, l.line.unit)} at {formatCurrency(l.line.offeredPrice!)}
                      </p>
                    )}
                  </>
                ),
              },
              { header: "Ordered", cell: ({ line }) => formatQuantity(line.quantity, line.unit) },
              { header: "Received", cell: ({ line }) => formatQuantity(line.receivedQuantity, line.unit) },
              { header: "Price", cell: ({ line }) => `${formatCurrency(line.price)} / ${line.unit}` },
              { header: "Amount", cell: ({ line }) => formatPaise(lineAmount(line.quantity, line.price)) },
            ]}
          />
          <p className="text-right text-base font-semibold text-slate-900">Total {formatCurrency(order.total)}</p>
        </>
      )}

      {canDeliver(order) && left.length > 0 && (
        <Card className="max-w-4xl">
          <CardHeader>
            <CardTitle>New delivery</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm action={createDeliveryAction.bind(null, organization.id, order.id)} submit="Make delivery note">
              {left.map(({ line, name, left: rest }) => (
                <div key={line.id} role="group" aria-label={name} className="grid grid-cols-2 items-end gap-2 border-b border-slate-100 pb-3 sm:flex">
                  <div className="col-span-2 sm:flex-1">
                    <p className="text-sm font-medium text-slate-900">{name}</p>
                    <p className="text-xs text-slate-500">Still to deliver: {formatQuantity(rest, line.unit)}</p>
                  </div>
                  <label className="sm:w-28">
                    <span className="mb-1 block text-xs text-slate-500">Quantity ({line.unit})</span>
                    <Input name={`quantity:${line.id}`} inputMode="decimal" defaultValue={plain(rest)} />
                  </label>
                  <label className="sm:w-28">
                    <span className="mb-1 block text-xs text-slate-500">Batch</span>
                    <Input name={`batch:${line.id}`} />
                  </label>
                  <label className="sm:w-36">
                    <span className="mb-1 block text-xs text-slate-500">Expires on</span>
                    <Input name={`expiresOn:${line.id}`} type="date" />
                  </label>
                </div>
              ))}
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Driver (optional)" htmlFor="driverName">
                  <Input id="driverName" name="driverName" />
                </FormField>
                <FormField label="Driver's phone (optional)" htmlFor="driverPhone">
                  <Input id="driverPhone" name="driverPhone" inputMode="tel" />
                </FormField>
                <FormField label="Vehicle number (optional)" htmlFor="vehicle">
                  <Input id="vehicle" name="vehicle" />
                </FormField>
                <FormField label="Note (optional)" htmlFor="deliveryNote">
                  <Input id="deliveryNote" name="note" />
                </FormField>
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" name="leaveNow" className="h-4 w-4 rounded border-slate-300" />
                It leaves now
              </label>
            </ActionForm>
          </CardContent>
        </Card>
      )}

      {deliveries.length > 0 && (
        <section className="flex max-w-4xl flex-col gap-3">
          <h2 className="text-sm font-semibold text-slate-900">Deliveries</h2>
          {deliveries.map(({ delivery, lines: packed }) => {
            const { invoice, credit_note: credit } = open.get(delivery.id)!;
            const paper = DELIVERY_STATUS[delivery.status];
            return (
              <Card key={delivery.id}>
                <CardContent className="flex flex-col gap-3 pt-5 text-sm">
                  <p className="flex flex-wrap items-center gap-2">
                    <Link href={`${base}/deliveries/${delivery.id}`} className="font-medium text-accent hover:underline">
                      {delivery.number}
                    </Link>
                    <Badge className={paper.className}>{paper.label}</Badge>
                    {delivery.byRestaurant && <span className="text-slate-500">written down by the restaurant</span>}
                  </p>
                  <ul>
                    {packed.map(({ line }) => (
                      <li key={line.id}>
                        {line.name}: {formatQuantity(line.quantity, line.unit)}
                        {line.acceptedQuantity !== null && Number(line.acceptedQuantity) !== Number(line.quantity) && (
                          <span className="text-red-700">
                            {" "}
                            (accepted {formatQuantity(line.acceptedQuantity, line.unit)}, rejected {formatQuantity(line.rejectedQuantity ?? 0, line.unit)})
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                  {delivery.status === "packed" && (
                    <ActionForm action={sendDeliveryAction.bind(null, organization.id, delivery.id)} submit="It is on the way" size="sm" />
                  )}
                  {invoice.length > 0 && (
                    <DetailsPanel label={`Make the invoice (${formatPaise(invoice.reduce((sum, l) => sum + l.amount, 0))})`}>
                      <ActionForm action={createBillAction.bind(null, organization.id, delivery.id, "invoice")} submit="Make invoice">
                        {organization.gstin ? (
                          invoice.map(({ line, quantity }) => {
                            const rate = lines.find((l) => l.line.id === line.orderLineId)?.gstRate ?? "0";
                            return (
                              <label key={line.id} className="flex items-center gap-2">
                                <span className="flex-1">
                                  {line.name}, {formatQuantity(quantity, line.unit)}
                                </span>
                                <span>GST %</span>
                                <Input name={`gst:${line.id}`} inputMode="decimal" defaultValue={plain((Number(rate) * 100).toFixed(2))} className="w-20" />
                              </label>
                            );
                          })
                        ) : (
                          <p className="text-slate-500">Your company has no GSTIN, so no GST is shown on it.</p>
                        )}
                        <FormField label="Note on the invoice (optional)" htmlFor={`note-${delivery.id}`}>
                          <Input id={`note-${delivery.id}`} name="note" />
                        </FormField>
                      </ActionForm>
                    </DetailsPanel>
                  )}
                  {credit.length > 0 && (
                    <DetailsPanel open label={`More was invoiced than accepted: ${formatPaise(credit.reduce((sum, l) => sum + l.amount, 0))}`}>
                      <ActionForm action={createBillAction.bind(null, organization.id, delivery.id, "credit_note")} submit="Make credit note">
                        <p className="text-slate-500">A credit note takes this off what the restaurant owes you. The invoice itself never changes.</p>
                        <FormField label="Reason (optional)" htmlFor={`credit-${delivery.id}`}>
                          <Input id={`credit-${delivery.id}`} name="note" />
                        </FormField>
                      </ActionForm>
                    </DetailsPanel>
                  )}
                  {(delivery.status === "packed" || delivery.status === "on_the_way") && (
                    <DetailsPanel label="Cancel this delivery">
                      <ActionForm action={cancelDeliveryAction.bind(null, organization.id, delivery.id)} submit="Cancel delivery" variant="destructive">
                        <FormField label="Reason" htmlFor={`reason-${delivery.id}`}>
                          <Input id={`reason-${delivery.id}`} name="reason" required />
                        </FormField>
                      </ActionForm>
                    </DetailsPanel>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </section>
      )}

      {bills.length > 0 && (
        <section className="flex flex-col gap-2 text-sm">
          <h2 className="font-semibold text-slate-900">Invoices and credit notes</h2>
          {bills.map((b) => (
            <p key={b.id}>
              <Link href={`${base}/bills/${b.id}`} className="font-medium text-accent hover:underline">
                {b.kind === "invoice" ? "Invoice" : "Credit note"} {b.number}
              </Link>{" "}
              · {formatPlainDay(b.issuedOn)} · {formatCurrency(b.total)}
            </p>
          ))}
        </section>
      )}

      {answerable && (
        <div className="flex max-w-4xl flex-col gap-3">
          {order.supplierStatus !== "waiting" && (
            <DetailsPanel label={order.supplierStatus === "changed" ? "Change your offer" : "Something changed? Offer it again"}>{answerForm}</DetailsPanel>
          )}
          <DetailsPanel label="Reject this order">
            <ActionForm action={rejectOrderAction.bind(null, organization.id, order.id)} submit="Reject order" variant="destructive">
              <FormField label="Reason, for the restaurant" htmlFor="reason">
                <Input id="reason" name="reason" required />
              </FormField>
            </ActionForm>
          </DetailsPanel>
        </div>
      )}
    </div>
  );
}
