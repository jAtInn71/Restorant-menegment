import { and, asc, eq, gte, isNotNull, isNull, lt, lte } from "drizzle-orm";
import { db } from "@/db";
import { bills, employees, goodsReceipts, payments, salaryPayments, suppliers } from "@/db/schema";
import { stockPeriod } from "@/db/queries/stock";
import { businessDate } from "@/db/tx";
import {
  csv,
  LEDGERS,
  opposite,
  refundEntries,
  saleEntries,
  supplierLedger,
  tallyLedgers,
  tallyVouchers,
  type Voucher,
} from "@/lib/accounting";
import { toPaise } from "@/lib/money";
import { ALL_METHOD_LABELS } from "@/lib/order-label";

export const EXPORT_FILES = {
  "bills.csv": "Bills",
  "payments.csv": "Money received and given back",
  "credit-notes.csv": "Credit notes (cancelled bills and refunds)",
  "purchases.csv": "Purchases",
  "salaries.csv": "Salaries",
  "tally-ledgers.xml": "Tally: ledgers",
  "tally-vouchers.xml": "Tally: vouchers",
} as const;
export type ExportFile = keyof typeof EXPORT_FILES;
export const isExportFile = (name: string): name is ExportFile => Object.hasOwn(EXPORT_FILES, name);

type Scope = { outletId: string; timeZone: string; from: string; to: string };

/** Counted by the day something happened, like the day report: a closed month never changes later. */
async function load({ outletId, timeZone, from, to }: Scope) {
  const { start, end } = stockPeriod(timeZone, from, to);
  const [issued, voided, money, bought, returned] = await Promise.all([
    db.select().from(bills).where(and(eq(bills.outletId, outletId), gte(bills.issuedAt, start), lt(bills.issuedAt, end))).orderBy(asc(bills.issuedAt)),
    db
      .select()
      .from(bills)
      .where(and(eq(bills.outletId, outletId), isNotNull(bills.voidedAt), gte(bills.voidedAt, start), lt(bills.voidedAt, end)))
      .orderBy(asc(bills.voidedAt)),
    db
      .select({ payment: payments, billNumber: bills.billNumber, customerName: bills.customerName, customerGstin: bills.customerGstin })
      .from(payments)
      .leftJoin(bills, eq(bills.id, payments.billId))
      .where(and(eq(payments.outletId, outletId), gte(payments.createdAt, start), lt(payments.createdAt, end)))
      .orderBy(asc(payments.createdAt)),
    db
      .select({ receipt: goodsReceipts, supplier: suppliers.name, gstin: suppliers.gstin })
      .from(goodsReceipts)
      .leftJoin(suppliers, eq(suppliers.id, goodsReceipts.supplierId))
      .where(and(eq(goodsReceipts.outletId, outletId), gte(goodsReceipts.receivedAt, start), lt(goodsReceipts.receivedAt, end)))
      .orderBy(asc(goodsReceipts.receivedAt)),
    db
      .select({ receipt: goodsReceipts, supplier: suppliers.name, gstin: suppliers.gstin })
      .from(goodsReceipts)
      .leftJoin(suppliers, eq(suppliers.id, goodsReceipts.supplierId))
      .where(and(eq(goodsReceipts.outletId, outletId), gte(goodsReceipts.reversedAt, start), lt(goodsReceipts.reversedAt, end)))
      .orderBy(asc(goodsReceipts.reversedAt)),
  ]);
  return { issued, voided, money, bought, returned, day: (at: Date | null) => businessDate(timeZone, at!) };
}
type Loaded = Awaited<ReturnType<typeof load>>;

function vouchers({ issued, voided, money, bought, returned, day }: Loaded): Voucher[] {
  const sales = issued.map((b): Voucher => ({ id: b.id, type: "Sales", day: day(b.issuedAt), number: b.billNumber, note: `Bill ${b.billNumber}`, entries: saleEntries(b) }));
  const cancelled = voided.map((b): Voucher => ({
    id: `${b.id}-void`,
    type: "Credit Note",
    day: day(b.voidedAt),
    number: b.creditNoteNumber ?? b.billNumber,
    note: `Cancels bill ${b.billNumber}: ${b.voidReason}`,
    entries: opposite(saleEntries(b)),
  }));
  const moved = money.flatMap(({ payment: p, billNumber }): Voucher[] => {
    const amount = toPaise(p.amount);
    const received = [
      { ledger: LEDGERS[p.method], amount },
      { ledger: LEDGERS.guests, amount: -amount },
    ];
    const about = `bill ${billNumber ?? "-"}${p.reference ? `, ${p.reference}` : ""}`;
    const base = { day: day(p.createdAt), number: p.id.slice(0, 8) };
    if (p.kind === "payment") return [{ ...base, id: p.id, type: "Receipt", note: `Payment of ${about}`, entries: received }];
    const back: Voucher = { ...base, id: p.id, type: "Payment", note: `${p.kind === "refund" ? "Refund" : "Wrong entry corrected"}, ${about}`, entries: opposite(received) };
    if (p.kind === "reversal") return [back];
    return [{ ...back, id: `${p.id}-note`, type: "Credit Note", number: p.creditNoteNumber ?? base.number, entries: refundEntries(p) }, back];
  });
  const purchase = (rows: Loaded["bought"], undone: boolean) =>
    rows.flatMap(({ receipt: r, supplier }): Voucher[] => {
      const amount = toPaise(r.total);
      if (amount === 0) return [];
      const entries = [
        { ledger: LEDGERS.purchases, amount },
        { ledger: supplier ? supplierLedger(supplier) : LEDGERS.market, amount: -amount },
      ];
      return [
        {
          id: undone ? `${r.id}-undone` : r.id,
          type: "Purchase",
          day: day(undone ? r.reversedAt : r.receivedAt),
          number: undone ? `${r.number}-U` : r.number,
          note: undone ? `Takes back ${r.number}: ${r.reverseReason}` : `Supplier bill ${r.supplierBillNumber ?? "-"}`,
          entries: undone ? opposite(entries) : entries,
        },
      ];
    });
  return [...sales, ...cancelled, ...moved, ...purchase(bought, false), ...purchase(returned, true)].filter((v) => v.entries.length > 0);
}

const sumTax = (lines: { cgst: string; sgst: string }[], key: "cgst" | "sgst") => lines.reduce((sum, l) => sum + toPaise(l[key]), 0) / 100;

export async function buildExport(file: ExportFile, scope: Scope): Promise<string> {
  if (file === "salaries.csv") {
    const rows = await db
      .select({ payment: salaryPayments, name: employees.name })
      .from(salaryPayments)
      .innerJoin(employees, eq(employees.id, salaryPayments.employeeId))
      .where(
        and(
          eq(salaryPayments.outletId, scope.outletId),
          isNull(salaryPayments.cancelledAt),
          gte(salaryPayments.paidOn, scope.from),
          lte(salaryPayments.paidOn, scope.to),
        ),
      )
      .orderBy(asc(salaryPayments.paidOn), asc(employees.name));
    return csv(
      ["Paid on", "For month", "Name", "Earned", "Extra", "Deduction", "Advance taken back", "Paid", "Method", "Note"],
      rows.map(({ payment: p, name }) => [
        p.paidOn, p.month.slice(0, 7), name, Number(p.earned), Number(p.extra), Number(p.deduction), Number(p.advance), Number(p.net), p.method, p.note,
      ]),
    );
  }
  const data = await load(scope);
  const { day } = data;
  switch (file) {
    case "bills.csv":
      return csv(
        ["Bill number", "Date", "Customer", "Customer GSTIN", "Subtotal", "Discount", "Delivery", "Taxable value", "CGST", "SGST", "Round off", "Total", "Cancelled on", "Credit note"],
        data.issued.map((b) => [
          b.billNumber, day(b.issuedAt), b.customerName, b.customerGstin, Number(b.subtotal), Number(b.discount), Number(b.deliveryCharge), Number(b.taxable),
          sumTax(b.taxLines, "cgst"), sumTax(b.taxLines, "sgst"), Number(b.roundOff), Number(b.total), b.voidedAt && day(b.voidedAt), b.creditNoteNumber,
        ]),
      );
    case "credit-notes.csv":
      return csv(
        ["Credit note", "Date", "For bill", "Kind", "Reason", "Customer", "Customer GSTIN", "Without tax", "Tax", "Total"],
        [
          ...data.voided.map((b) => [
            b.creditNoteNumber, day(b.voidedAt), b.billNumber, "Bill cancelled", b.voidReason, b.customerName, b.customerGstin,
            (toPaise(b.total) - toPaise(b.tax)) / 100, Number(b.tax), Number(b.total),
          ]),
          ...data.money
            .filter((m) => m.payment.kind === "refund")
            .map(({ payment: p, ...bill }) => [
              p.creditNoteNumber, day(p.createdAt), bill.billNumber, "Refund", p.reason, bill.customerName, bill.customerGstin,
              (toPaise(p.amount) - toPaise(p.taxAmount)) / 100, Number(p.taxAmount), Number(p.amount),
            ]),
        ],
      );
    case "payments.csv":
      return csv(
        ["Date", "Bill number", "Kind", "Method", "Amount", "Reference", "Reason"],
        data.money.map(({ payment: p, billNumber }) => [
          day(p.createdAt), billNumber, { payment: "Received", refund: "Refund", reversal: "Wrong entry corrected" }[p.kind], ALL_METHOD_LABELS[p.method],
          p.kind === "payment" ? Number(p.amount) : -Number(p.amount), p.reference, p.reason,
        ]),
      );
    case "purchases.csv": {
      const row = ({ receipt: r, supplier, gstin }: Loaded["bought"][number], undone: boolean) => [
        r.number, day(undone ? r.reversedAt : r.receivedAt), supplier ?? "Market or shop", gstin, r.supplierBillNumber,
        undone ? -Number(r.total) : Number(r.total), undone ? `Taken back: ${r.reverseReason}` : r.note,
      ];
      return csv(
        ["Receipt", "Date", "Supplier", "Supplier GSTIN", "Supplier bill", "Total", "Note"],
        [...data.bought.map((r) => row(r, false)), ...data.returned.map((r) => row(r, true))],
      );
    }
    case "tally-ledgers.xml":
      return tallyLedgers([...data.bought, ...data.returned].flatMap((r) => r.supplier ?? []));
    case "tally-vouchers.xml":
      return tallyVouchers(vouchers(data));
  }
}
