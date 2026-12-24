import type { SubscriptionInvoice } from "@/db/queries/subscriptions";
import type { InvoiceParty } from "@/db/schema";
import { PLATFORM_TIME_ZONE } from "@/lib/account";
import { formatCurrency, formatDate, formatLastDay } from "@/lib/format";
import { STATES } from "@/lib/states";

const day = (value: string) => formatDate(`${value}T12:00:00Z`);

function Party({ title, party }: { title: string; party: InvoiceParty }) {
  return (
    <div className="[overflow-wrap:anywhere]">
      <p className="text-xs text-slate-500">{title}</p>
      <p className="font-semibold">{party.name}</p>
      <p className="whitespace-pre-line">{party.address}</p>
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

/** Our own invoice to a restaurant. Everything comes from the saved invoice, never from today's settings. */
export function InvoicePaper({ invoice }: { invoice: SubscriptionInvoice }) {
  const { seller, buyer } = invoice;
  const percent = (part: number) => `${Number((Number(invoice.gstRate) * 100 * part).toFixed(2))}%`;
  const rows = [
    ["Plan price", invoice.price],
    Number(invoice.credit) > 0 && ["Unused days of the old plan", `-${invoice.credit}`],
    ["Taxable value", invoice.taxable],
    Number(invoice.cgst) > 0 && [`CGST ${percent(0.5)}`, invoice.cgst],
    Number(invoice.sgst) > 0 && [`SGST ${percent(0.5)}`, invoice.sgst],
    Number(invoice.igst) > 0 && [`IGST ${percent(1)}`, invoice.igst],
  ].filter((row): row is [string, string] => !!row);

  return (
    <article className="flex w-full max-w-2xl flex-col gap-6 rounded-[var(--radius-lg)] border border-slate-200 bg-white p-6 text-sm print:border-0 print:p-0">
      <header className="flex flex-wrap justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">
            {!invoice.number ? "Payment request" : seller.gstin ? "Tax invoice" : "Invoice"}
          </h1>
          {invoice.number ? <p>No. {invoice.number}</p> : <p>The numbered invoice is made when it is paid.</p>}
          <p>
            {invoice.paidAt
              ? `Date: ${formatDate(invoice.paidAt, { timeZone: PLATFORM_TIME_ZONE })}`
              : `Please pay by ${day(invoice.dueOn)}`}
          </p>
        </div>
        {invoice.status === "refunded" && (
          <p className="self-start border border-red-700 p-2 font-semibold text-red-700">
            REFUNDED on {formatDate(invoice.refundedAt!)}
            <br />
            Credit note {invoice.creditNoteNumber}
          </p>
        )}
        {invoice.status === "void" && <p className="self-start border border-slate-500 p-2 font-semibold">CANCELLED</p>}
      </header>
      <div className="grid gap-4 sm:grid-cols-2 print:grid-cols-2">
        <Party title="From" party={seller} />
        <Party title="To" party={buyer} />
      </div>
      <div>
        <p className="font-medium">
          {invoice.planName} plan, {invoice.interval}
          {invoice.periodStart && invoice.periodEnd && `, ${day(invoice.periodStart)} to ${formatLastDay(invoice.periodEnd)}`}
        </p>
        <p className="text-slate-500">SAC {invoice.sacCode}</p>
        <dl className="mt-3 flex flex-col gap-1 border-y border-slate-200 py-3">
          {rows.map(([label, amount]) => (
            <div key={label} className="flex justify-between">
              <dt>{label}</dt>
              <dd className="tabular-nums">{formatCurrency(amount)}</dd>
            </div>
          ))}
        </dl>
        <p className="flex justify-between py-3 text-base font-semibold">
          <span>Total</span>
          <span className="tabular-nums">{formatCurrency(invoice.total)}</span>
        </p>
        {invoice.paidAt && (
          <p className="text-slate-600">
            Paid by {invoice.method === "test" ? "test payment (no real money)" : invoice.method}, reference {invoice.reference}
          </p>
        )}
      </div>
      <footer className="text-xs text-slate-500">
        {buyer.stateCode && `Place of supply: ${STATES[buyer.stateCode]} (${buyer.stateCode}). `}
        Made by computer, valid without a signature.
      </footer>
    </article>
  );
}
