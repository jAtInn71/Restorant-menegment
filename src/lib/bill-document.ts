import type { bills, orderItems, orders, payments, tenants } from "@/db/schema";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { fromPaise, toPaise } from "@/lib/money";
import { ALL_METHOD_LABELS, orderLabel, shortId } from "@/lib/order-label";

type Row = { label: string; value: string };

/** What is printed, on screen, on paper and in the PDF alike. All text, already formatted. */
export type BillDocument = {
  name: string;
  header: string[];
  title: string;
  /** Shown in a box, e.g. that the bill was cancelled. */
  notice?: string;
  meta: string[];
  lines: { name: string; details: string[]; quantity: number; amount: string }[];
  rows: Row[];
  total: string;
  payments: Row[];
  footer: string;
  fileName: string;
};

type Tenant = Pick<typeof tenants.$inferSelect, "name" | "address" | "phone" | "currency" | "timezone">;
type Order = typeof orders.$inferSelect;

/** Everything comes from the saved bill, never from today's menu or settings. */
export function billDocument(
  bill: typeof bills.$inferSelect,
  order: Pick<Order, "orderType" | "tableNumber">,
  received: (typeof payments.$inferSelect)[],
  { currency, timezone }: Tenant,
): BillDocument {
  const { seller } = bill;
  const money = (amount: string) => formatCurrency(amount, currency);
  const undone = new Set(received.filter((p) => p.kind === "reversal").map((p) => p.originalPaymentId));
  const text = (lines: (string | false | null | undefined)[]) => lines.filter((l): l is string => !!l);

  return {
    name: seller.name,
    header: text([
      seller.legalName,
      seller.address,
      seller.phone && `Phone: ${seller.phone}`,
      seller.gstin && `GSTIN: ${seller.gstin}`,
      seller.fssaiNumber && `FSSAI: ${seller.fssaiNumber}`,
    ]),
    title: seller.gstin ? "Tax invoice" : "Bill",
    notice: bill.voidedAt ? `CANCELLED. Credit note ${bill.creditNoteNumber}` : undefined,
    meta: text([
      `Bill no: ${bill.billNumber}`,
      formatDateTime(bill.issuedAt, timezone),
      orderLabel({ ...order, guestName: null }),
      bill.customerName && `Customer: ${bill.customerName}`,
      bill.customerGstin && `Customer GSTIN: ${bill.customerGstin}`,
    ]),
    lines: bill.lines.map((line) => ({
      name: line.name,
      details: text([line.details, `@ ${money(line.price)}`]),
      quantity: line.quantity,
      amount: money(line.amount),
    })),
    rows: [
      { label: bill.pricesIncludeTax ? "Subtotal (tax included)" : "Subtotal", value: money(bill.subtotal) },
      ...(Number(bill.discount) > 0 ? [{ label: "Discount", value: `-${money(bill.discount)}` }] : []),
      ...(Number(bill.deliveryCharge) > 0 ? [{ label: "Delivery", value: money(bill.deliveryCharge) }] : []),
      { label: "Taxable value", value: money(bill.taxable) },
      ...bill.taxLines.flatMap((t) => {
        const on = `${Number((t.rate * 50).toFixed(3))}% on ${money(t.taxable)}`;
        return [
          { label: `CGST ${on}`, value: money(t.cgst) },
          { label: `SGST ${on}`, value: money(t.sgst) },
        ];
      }),
      ...(Number(bill.roundOff) !== 0 ? [{ label: "Round off", value: money(bill.roundOff) }] : []),
    ],
    total: money(bill.total),
    // Entry mistakes and their corrections are not the customer's concern.
    payments: received
      .filter((p) => p.billId === bill.id && p.kind !== "reversal" && !undone.has(p.id))
      .map((p) =>
        p.kind === "refund"
          ? { label: `Refund, ${ALL_METHOD_LABELS[p.method]} (${p.creditNoteNumber})`, value: `-${money(p.amount)}` }
          : { label: p.method === "online" ? "Paid online" : `Paid by ${ALL_METHOD_LABELS[p.method]}`, value: money(p.amount) },
      ),
    footer: seller.footer || "Thank you, visit again!",
    fileName: `bill-${bill.billNumber.replaceAll("/", "-")}.pdf`,
  };
}

/** Before the bill is made there is only a running total, and it must not look like a bill. */
export function orderSummary(order: Order, items: (typeof orderItems.$inferSelect)[], tenant: Tenant): BillDocument {
  const money = (amount: string) => formatCurrency(amount, tenant.currency);
  return {
    name: tenant.name,
    header: [tenant.address, tenant.phone && `Phone: ${tenant.phone}`].filter((l): l is string => !!l),
    title: "Order summary, not a bill",
    meta: [`Order ${shortId(order.id)}`, formatDateTime(order.createdAt, tenant.timezone), orderLabel(order)],
    lines: items
      .filter((i) => i.status !== "voided")
      .map((i) => ({
        name: i.nameSnapshot,
        details: i.modifiers.length > 0 ? [i.modifiers.map((m) => m.name).join(", ")] : [],
        quantity: i.quantity,
        amount: money(fromPaise(toPaise(i.priceSnapshot) * i.quantity)),
      })),
    rows: [
      { label: "Subtotal", value: money(order.subtotal) },
      ...(Number(order.discount) > 0 ? [{ label: "Discount", value: `-${money(order.discount)}` }] : []),
      ...(Number(order.deliveryCharge) > 0 ? [{ label: "Delivery", value: money(order.deliveryCharge) }] : []),
      { label: order.pricesIncludeTax ? "Tax (included in prices)" : "Tax", value: money(order.tax) },
      ...(Number(order.roundOff) !== 0 ? [{ label: "Round off", value: money(order.roundOff) }] : []),
    ],
    total: money(order.total),
    payments: [],
    footer: "The restaurant gives the final bill when you pay.",
    fileName: `order-${order.id.slice(0, 8)}.pdf`,
  };
}
