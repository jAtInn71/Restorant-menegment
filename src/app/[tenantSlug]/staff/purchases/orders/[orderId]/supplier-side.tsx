import Link from "next/link";
import { receiveGoodsAction } from "@/app/[tenantSlug]/staff/stock-actions";
import { agreeToOfferAction } from "@/app/[tenantSlug]/staff/suppliers/actions";
import { formatPaise, formatPlainDay } from "@/components/supplier-papers";
import { MaterialRows } from "@/components/stock-rows";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import type { getPurchaseOrder } from "@/db/queries/purchases";
import type { getDeliveriesOfOrder } from "@/db/queries/supplier-deliveries";
import type { getBillsOfOrder } from "@/db/queries/supplier-money";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { formatQuantity, lineAmount } from "@/lib/stock";
import { DELIVERY_STATUS } from "@/lib/supplier";

type Found = NonNullable<Awaited<ReturnType<typeof getPurchaseOrder>>>;
type Delivery = Awaited<ReturnType<typeof getDeliveriesOfOrder>>[number];

/** The supplier's offer next to what was ordered. Agreeing or cancelling is up to the restaurant. */
export function OfferCard({ found, tenantSlug, canManage }: { found: Found; tenantSlug: string; canManage: boolean }) {
  const { order, lines } = found;
  const changed = lines.filter(({ line }) => line.offeredQuantity !== null);
  const total = lines.reduce((sum, { line }) => sum + lineAmount(line.offeredQuantity ?? line.quantity, line.offeredPrice ?? line.price), 0);
  return (
    <Card className="max-w-3xl border-amber-300">
      <CardHeader>
        <CardTitle>{found.supplier.name} wants a change</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm text-slate-700">
        <ul className="flex flex-col gap-2">
          {changed.map(({ line, material }) => (
            <li key={line.id}>
              <span className="font-medium text-slate-900">{material}</span>
              {Number(line.offeredQuantity) === 0 ? (
                <span className="block">Cannot deliver it (you asked for {formatQuantity(line.quantity, line.unit)})</span>
              ) : (
                <>
                  {line.offeredQuantity !== line.quantity && (
                    <span className="block">
                      Quantity: <s>{formatQuantity(line.quantity, line.unit)}</s> → <strong>{formatQuantity(line.offeredQuantity!, line.unit)}</strong>
                    </span>
                  )}
                  {line.offeredPrice !== line.price && (
                    <span className="block">
                      Price per {line.unit}: <s>{formatCurrency(line.price)}</s> → <strong>{formatCurrency(line.offeredPrice!)}</strong>
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
        <p className="font-semibold text-slate-900">
          New total {formatPaise(total)} (was {formatCurrency(order.total)})
        </p>
        {canManage && (
          <>
            <ActionForm
              action={agreeToOfferAction.bind(null, tenantSlug, order.outletId, order.id, order.answeredAt!.toISOString())}
              submit="Agree to the change"
            />
            <p className="text-slate-500">Not good? Cancel the order below, and the supplier is told.</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** Deliveries of a connected supplier. One that is on the way is received right here, against its delivery note. */
export function OrderDeliveries({
  found,
  deliveries,
  tenantSlug,
  canManage,
}: {
  found: Found;
  deliveries: Delivery[];
  tenantSlug: string;
  canManage: boolean;
}) {
  const shown = deliveries.filter((d) => d.delivery.status !== "cancelled" || d.delivery.sentAt);
  if (shown.length === 0) return null;
  return (
    <section className="flex max-w-4xl flex-col gap-3">
      <h2 className="text-sm font-semibold text-slate-900">Deliveries</h2>
      {shown.map(({ delivery, lines }) => (
        <Card key={delivery.id}>
          <CardContent className="flex flex-col gap-3 pt-5 text-sm text-slate-700">
            <p className="flex flex-wrap items-center gap-2">
              {delivery.status === "on_the_way" || delivery.status === "received" ? (
                <Link href={`/${tenantSlug}/staff/purchases/deliveries/${delivery.id}`} className="font-medium text-accent hover:underline">
                  {delivery.number}
                </Link>
              ) : (
                <span className="font-medium">{delivery.number}</span>
              )}
              <Badge className={DELIVERY_STATUS[delivery.status].className}>{DELIVERY_STATUS[delivery.status].label}</Badge>
              {delivery.sentAt && !delivery.byRestaurant && <span className="text-slate-500">left {formatDateTime(delivery.sentAt)}</span>}
            </p>
            {[delivery.driverName, delivery.driverPhone, delivery.vehicle].some(Boolean) && (
              <p>Driver: {[delivery.driverName, delivery.driverPhone, delivery.vehicle].filter(Boolean).join(" · ")}</p>
            )}
            {delivery.note && <p>Supplier&apos;s note: {delivery.note}</p>}
            {delivery.cancelReason && <p>Not coming: {delivery.cancelReason}</p>}
            {delivery.status === "on_the_way" && canManage ? (
              <ActionForm
                action={receiveGoodsAction.bind(null, tenantSlug, found.order.outletId, found.order.id, delivery.id)}
                submit="Add to stock"
              >
                <p className="text-slate-500">
                  Count the goods. Write what you accept, and damaged goods you send back under Rejected. What did not come counts as neither.
                </p>
                <MaterialRows
                  name="lines"
                  fixed
                  materials={lines.map(({ line, materialId }) => {
                    const ordered = found.lines.find((l) => l.line.materialId === materialId)!;
                    return {
                      id: materialId,
                      name: line.name === ordered.material ? line.name : `${ordered.material} (${line.name})`,
                      unit: ordered.stockUnit,
                      units: [{ name: line.unit, size: Number(ordered.line.unitSize) }],
                    };
                  })}
                  fields={["quantity", "rejectedQuantity", "batch", "expiresOn"]}
                  labels={{ quantity: "Accepted" }}
                  initial={lines.map(({ line, materialId }) => ({
                    materialId,
                    unit: line.unit,
                    quantity: String(Number(line.quantity)),
                    batch: line.batch ?? "",
                    expiresOn: line.expiresOn ?? "",
                  }))}
                />
                <FormField label="Note (optional)" htmlFor={`note-${delivery.id}`}>
                  <Input id={`note-${delivery.id}`} name="note" />
                </FormField>
              </ActionForm>
            ) : (
              <ul>
                {lines.map(({ line }) => (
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
            )}
          </CardContent>
        </Card>
      ))}
    </section>
  );
}

export function OrderBills({ bills, tenantSlug }: { bills: Awaited<ReturnType<typeof getBillsOfOrder>>; tenantSlug: string }) {
  if (bills.length === 0) return null;
  return (
    <section className="flex flex-col gap-2 text-sm">
      <h2 className="font-semibold text-slate-900">Supplier&apos;s invoices</h2>
      {bills.map((b) => (
        <p key={b.id}>
          <Link href={`/${tenantSlug}/staff/purchases/bills/${b.id}`} className="font-medium text-accent hover:underline">
            {b.kind === "invoice" ? "Invoice" : "Credit note"} {b.number}
          </Link>{" "}
          · {formatPlainDay(b.issuedOn)} · {formatCurrency(b.total)}
          {b.dueOn && ` · pay by ${formatPlainDay(b.dueOn)}`}
        </p>
      ))}
    </section>
  );
}
