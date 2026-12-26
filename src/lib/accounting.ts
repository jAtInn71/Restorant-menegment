import type { TaxLine } from "@/lib/money";
import { fromPaise, toPaise } from "@/lib/money";

// Files for the accountant: CSV tables, and vouchers for Tally.

/** Numbers stay numbers. Text that a spreadsheet would run as a formula is disarmed with a quote mark. */
export function csv(header: string[], rows: (string | number | null | undefined)[][]) {
  const cell = (value: string | number | null | undefined) => {
    if (typeof value === "number") return String(value);
    const text = (value ?? "").replace(/^(?=[\s]*[=+\-@\t\r])/, "'");
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  // The mark at the start makes Excel read names in Indian scripts correctly.
  return `\uFEFF${[header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}

/** Positive is debit, negative is credit, in paise. */
export type Entry = { ledger: string; amount: number };
export type Voucher = { id: string; type: "Sales" | "Receipt" | "Payment" | "Credit Note" | "Purchase"; day: string; number: string; note: string; entries: Entry[] };

export const LEDGERS = {
  guests: "Restaurant Guests",
  sales: "Restaurant Sales",
  cgst: "CGST Output",
  sgst: "SGST Output",
  roundOff: "Round Off",
  purchases: "Food Purchases",
  market: "Market Purchases",
  cash: "Restaurant Cash",
  upi: "UPI Receipts",
  card: "Card Receipts",
  online: "Online Payment Receipts",
  other: "Other Receipts",
} as const;
const GROUPS: Record<keyof typeof LEDGERS, string> = {
  guests: "Sundry Debtors",
  sales: "Sales Accounts",
  cgst: "Duties & Taxes",
  sgst: "Duties & Taxes",
  roundOff: "Indirect Expenses",
  purchases: "Purchase Accounts",
  market: "Sundry Creditors",
  cash: "Cash-in-Hand",
  // Money that is on its way to the bank account.
  upi: "Current Assets",
  card: "Current Assets",
  online: "Current Assets",
  other: "Current Assets",
};
export const supplierLedger = (name: string) => `Supplier - ${name}`;

/** What a bill does to the accounts. The rounding takes up whatever is left, so the entries always balance. */
export function saleEntries(bill: { taxable: string; taxLines: TaxLine[]; total: string }): Entry[] {
  const sum = (key: "cgst" | "sgst") => bill.taxLines.reduce((total, line) => total + toPaise(line[key]), 0);
  const [total, taxable, cgst, sgst] = [toPaise(bill.total), toPaise(bill.taxable), sum("cgst"), sum("sgst")];
  return [
    { ledger: LEDGERS.guests, amount: total },
    { ledger: LEDGERS.sales, amount: -taxable },
    { ledger: LEDGERS.cgst, amount: -cgst },
    { ledger: LEDGERS.sgst, amount: -sgst },
    { ledger: LEDGERS.roundOff, amount: taxable + cgst + sgst - total },
  ].filter((e) => e.amount !== 0);
}

export function refundEntries(refund: { amount: string; taxAmount: string }): Entry[] {
  const [amount, tax] = [toPaise(refund.amount), toPaise(refund.taxAmount)];
  const cgst = Math.floor(tax / 2);
  return [
    { ledger: LEDGERS.sales, amount: amount - tax },
    { ledger: LEDGERS.cgst, amount: cgst },
    { ledger: LEDGERS.sgst, amount: tax - cgst },
    { ledger: LEDGERS.guests, amount: -amount },
  ].filter((e) => e.amount !== 0);
}
export const opposite = (entries: Entry[]) => entries.map((e) => ({ ...e, amount: 0 - e.amount }));

const xml = (text: string) =>
  text
    // Characters that are not allowed in XML at all.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const envelope = (report: string, messages: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>${report}</REPORTNAME></REQUESTDESC><REQUESTDATA>
${messages.map((m) => `<TALLYMESSAGE xmlns:UDF="TallyUDF">${m}</TALLYMESSAGE>`).join("\n")}
</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>
`;

export function tallyLedgers(suppliers: string[]) {
  const all = [
    ...(Object.keys(LEDGERS) as (keyof typeof LEDGERS)[]).map((key) => [LEDGERS[key], GROUPS[key]]),
    ...[...new Set(suppliers)].map((name) => [supplierLedger(name), "Sundry Creditors"]),
  ];
  return envelope(
    "All Masters",
    all.map(([name, group]) => `<LEDGER NAME="${xml(name)}" ACTION="Create"><NAME>${xml(name)}</NAME><PARENT>${xml(group)}</PARENT></LEDGER>`),
  );
}

export function tallyVouchers(vouchers: Voucher[]) {
  return envelope(
    "Vouchers",
    vouchers.map((v) => {
      if (v.entries.reduce((sum, e) => sum + e.amount, 0) !== 0) throw new Error(`Voucher ${v.number} does not balance`);
      const entries = v.entries
        // Tally writes debits as negative amounts.
        .map((e) => `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(e.ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${e.amount > 0 ? "Yes" : "No"}</ISDEEMEDPOSITIVE><AMOUNT>${fromPaise(0 - e.amount)}</AMOUNT></ALLLEDGERENTRIES.LIST>`)
        .join("");
      // The same REMOTEID again replaces the voucher, so importing a file twice does not count it twice.
      return `<VOUCHER REMOTEID="${xml(v.id)}" VCHTYPE="${v.type}" ACTION="Create"><DATE>${v.day.replaceAll("-", "")}</DATE><VOUCHERTYPENAME>${v.type}</VOUCHERTYPENAME><VOUCHERNUMBER>${xml(v.number)}</VOUCHERNUMBER><NARRATION>${xml(v.note)}</NARRATION>${entries}</VOUCHER>`;
    }),
  );
}
