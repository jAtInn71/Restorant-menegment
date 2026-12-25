import Link from "next/link";
import type { ReactNode } from "react";
import { DataTable } from "@/components/ui/data-table";
import type { getDelivery } from "@/db/queries/supplier-deliveries";
import type { getBill, StatementRow } from "@/db/queries/supplier-money";
import type { InvoiceParty } from "@/db/schema";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/format";
import { fromPaise } from "@/lib/money";
import { STATES } from "@/lib/states";
import { formatQuantity } from "@/lib/stock";
import { DELIVERY_STATUS } from "@/lib/supplier";

// Papers and lists that the supplier and the restaurant see alike.

export const formatPlainDay = (value: string) => formatDate(`${value}T12:00:00Z`);
export const formatPaise = (paise: number) => formatCurrency(fromPaise(paise));

function Party({ title, party }: { title: string; party: Partial<InvoiceParty> & { phone?: string | null } }) {
  return (
    <div className="[overflow-wrap:anywhere]">
      <p className="text-xs text-slate-500">{title}</p>
      <p className="font-semibold">{party.name}</p>
      <p className="whitespace-pre-line">{party.address}</p>
      {party.phone && <p>{party.phone}</p>}
      {party.stateCode && (
        <p>
          State: {STATES[party.stateCode]} ({party.stateCode})
        </p>
      )}
      {party.gstin && <p>GSTIN: {party.gstin}</p>}
      {party.email && <p>{party.email}</p>}
    </div>
  );
}

function Paper({ children }: { children: ReactNode }) {
  return (
    <article className="flex w-full max-w-3xl flex-col gap-6 rounded-[var(--radius-lg)] border border-slate-200 bg-white p-6 text-sm print:border-0 print:p-0">
      {children}
    </article>
  );
}

export function DeliveryNote({ found }: { found: NonNullable<Awaited<ReturnType<typeof getDelivery>>> }) {
  const { delivery, order, company, outlet, lines } = found;
  const received = delivery.status === "received";
  return (
    <Paper>
      <header className="flex flex-wrap justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Delivery note</h2>
          <p>No. {delivery.number}</p>
          <p>Order {order.number}</p>
          <p>{delivery.sentAt ? `Left ${formatDateTime(delivery.sentAt)}` : `Packed ${formatDateTime(delivery.createdAt)}`}</p>
        </div>
        <p className="font-semibold">{DELIVERY_STATUS[delivery.status].label}</p>
      </header>
      <div className="grid gap-4 sm:grid-cols-2 print:grid-cols-2">
        <Party title="From" party={{ ...company, name: company.legalName ?? company.name }} />
        <Party title="Deliver to" party={{ ...outlet, name: `${found.restaurant}, ${outlet.name}` }} />
      </div>
      <DataTable
        rowKey={(l) => l.id}
        rows={lines}
        columns={[
          { header: "Product", cell: (l) => l.name },
          { header: "Sent", cell: (l) => formatQuantity(l.quantity, l.unit) },
          ...(received
            ? [
                { header: "Accepted", cell: (l: (typeof lines)[number]) => formatQuantity(l.acceptedQuantity ?? 0, l.unit) },
                { header: "Rejected", cell: (l: (typeof lines)[number]) => (Number(l.rejectedQuantity) ? formatQuantity(l.rejectedQuantity!, l.unit) : "—") },
              ]
            : []),
          { header: "Batch", cell: (l) => l.batch ?? "—" },
          { header: "Expires", cell: (l) => (l.expiresOn ? formatPlainDay(l.expiresOn) : "—") },
        ]}
      />
      {delivery.byRestaurant && <p>Written down by the restaurant: the goods came without a delivery note.</p>}
      {[delivery.driverName, delivery.driverPhone, delivery.vehicle].some(Boolean) && (
        <p>Driver: {[delivery.driverName, delivery.driverPhone, delivery.vehicle].filter(Boolean).join(", ")}</p>
      )}
      {delivery.note && <p>Note: {delivery.note}</p>}
      {delivery.cancelReason && <p>Cancelled: {delivery.cancelReason}</p>}
      {received && <p>Received {formatDateTime(delivery.receivedAt!)}</p>}
      {!received && <p className="hidden pt-10 print:block">Received by (name and signature): ______________________________</p>}
    </Paper>
  );
}

export function BillPaper({ found }: { found: NonNullable<Awaited<ReturnType<typeof getBill>>> }) {
  const { bill, lines, corrects, delivery, order } = found;
  const { seller, buyer } = bill;
  const invoice = bill.kind === "invoice";
  const taxes = [
    ["Taxable value", bill.taxable],
    ["CGST", bill.cgst],
    ["SGST", bill.sgst],
    ["IGST", bill.igst],
  ].filter(([label, amount]) => label === "Taxable value" || Number(amount) > 0);
  return (
    <Paper>
      <header>
        <h2 className="text-xl font-semibold">{!invoice ? "Credit note" : seller.gstin ? "Tax invoice" : "Bill of supply"}</h2>
        <p>No. {bill.number}</p>
        <p>Date: {formatPlainDay(bill.issuedOn)}</p>
        {bill.dueOn && <p>Please pay by {formatPlainDay(bill.dueOn)}</p>}
        {corrects && (
          <p>
            For invoice {corrects.number} of {formatPlainDay(corrects.issuedOn)}
          </p>
        )}
        <p className="text-slate-500">
          Order {order.number}, delivery note {delivery.number}
        </p>
      </header>
      <div className="grid gap-4 sm:grid-cols-2 print:grid-cols-2">
        <Party title="From" party={seller} />
        <Party title="To" party={buyer} />
      </div>
      <DataTable
        rowKey={(l) => l.id}
        rows={lines}
        columns={[
          { header: "Product", cell: (l) => l.name },
          { header: "HSN", cell: (l) => l.hsnCode ?? "—" },
          { header: "Quantity", cell: (l) => formatQuantity(l.quantity, l.unit) },
          { header: "Price", cell: (l) => formatCurrency(l.price) },
          { header: "GST", cell: (l) => `${Number((Number(l.gstRate) * 100).toFixed(2))}%` },
          { header: "Amount", cell: (l) => formatCurrency(l.amount) },
        ]}
      />
      <dl className="ml-auto flex w-full max-w-xs flex-col gap-1">
        {taxes.map(([label, amount]) => (
          <div key={label} className="flex justify-between">
            <dt>{label}</dt>
            <dd className="tabular-nums">{formatCurrency(amount)}</dd>
          </div>
        ))}
        <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold">
          <dt>{invoice ? "Total" : "Taken off"}</dt>
          <dd className="tabular-nums">{formatCurrency(bill.total)}</dd>
        </div>
      </dl>
      {bill.note && <p>Note: {bill.note}</p>}
      {invoice && found.paymentDetails && (
        <div>
          <p className="text-xs text-slate-500">How to pay</p>
          <p className="whitespace-pre-line">{found.paymentDetails}</p>
        </div>
      )}
      <footer className="text-xs text-slate-500">
        Prices include GST. {buyer.stateCode && `Place of supply: ${STATES[buyer.stateCode]} (${buyer.stateCode}). `}
        Made by computer, valid without a signature.
      </footer>
    </Paper>
  );
}

export function StatementTable({
  rows,
  billPath,
  action,
}: {
  rows: StatementRow[];
  billPath: string;
  /** What can be done with a payment that still counts. */
  action?: (paymentId: string) => ReactNode;
}) {
  if (rows.length === 0) return <p className="text-sm text-slate-500">No invoices or payments yet.</p>;
  return (
    <DataTable
      rowKey={(r) => r.key}
      rows={rows}
      columns={[
        { header: "Date", className: "whitespace-nowrap", cell: (r) => formatPlainDay(r.day) },
        {
          header: "What",
          cell: (r) =>
            r.billId ? (
              <Link href={`${billPath}/${r.billId}`} className="font-medium text-accent hover:underline">
                {r.text}
              </Link>
            ) : (
              r.text
            ),
        },
        { header: "Owed", cell: (r) => (r.amount > 0 ? formatPaise(r.amount) : "") },
        { header: "Paid or credited", cell: (r) => (r.amount <= 0 ? formatPaise(-r.amount) : "") },
        { header: "Balance", cell: (r) => formatPaise(r.balance) },
        ...(action ? [{ header: "", className: "print:hidden", cell: (r: StatementRow) => r.paymentId && action(r.paymentId) }] : []),
      ]}
    />
  );
}
