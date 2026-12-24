import type { BillDocument } from "@/lib/bill-document";

export function BillReceipt({ bill }: { bill: BillDocument }) {
  return (
    <article className="mx-auto w-full max-w-[72mm] bg-white p-3 text-xs text-black [overflow-wrap:anywhere] print:p-0">
      <header className="text-center">
        <h1 className="text-base font-bold">{bill.name}</h1>
        {bill.header.map((line) => (
          <p key={line}>{line}</p>
        ))}
        <p className="mt-2 font-semibold">{bill.title}</p>
        {bill.notice && <p className="mt-1 border border-black p-1 font-bold">{bill.notice}</p>}
      </header>

      <div className="mt-2 border-t border-dashed border-black pt-2">
        {bill.meta.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>

      <table className="mt-2 w-full border-y border-dashed border-black">
        <thead>
          <tr className="text-left">
            <th className="py-1">Item</th>
            <th className="px-1 text-right">Qty</th>
            <th className="text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {bill.lines.map((line, i) => (
            <tr key={i} className="align-top">
              <td className="py-0.5">
                {line.name}
                {line.details.map((detail) => (
                  <span key={detail} className="block text-[10px]">
                    {detail}
                  </span>
                ))}
              </td>
              <td className="px-1 py-0.5 text-right">{line.quantity}</td>
              <td className="whitespace-nowrap py-0.5 text-right">{line.amount}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <Rows rows={bill.rows} />
      <p className="mt-1 flex justify-between border-y border-black py-1 text-sm font-bold">
        <span>Total</span>
        <span>{bill.total}</span>
      </p>
      <Rows rows={bill.payments} />
      <p className="mt-3 text-center">{bill.footer}</p>
    </article>
  );
}

function Rows({ rows }: { rows: BillDocument["rows"] }) {
  return (
    <dl className="mt-1">
      {rows.map((row, i) => (
        <div key={i} className="flex justify-between gap-2">
          <dt>{row.label}</dt>
          <dd className="whitespace-nowrap">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
