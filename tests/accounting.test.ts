import { describe, expect, it } from "vitest";
import { buildExport } from "@/db/queries/accounting";
import { getPaymentsForOrder, issueBill, recordPayment, refundPayment, reversePayment, voidBill } from "@/db/queries/billing";
import { createOrder } from "@/db/queries/orders";
import { businessDate } from "@/db/tx";
import { csv, saleEntries, tallyVouchers } from "@/lib/accounting";
import { makeRestaurant, openTestShift } from "./helpers";

const TZ = "Asia/Kolkata";
const amounts = (voucher: string) => [...voucher.matchAll(/<LEDGERNAME>(.*?)<\/LEDGERNAME>.*?<AMOUNT>(.*?)<\/AMOUNT>/g)].map((m) => [m[1], Number(m[2])] as const);

async function busyDay() {
  const r = await makeRestaurant({ roundOff: true });
  await openTestShift(r.actor);
  const sell = async (quantity: number, guestName?: string) => {
    const { id } = await createOrder(r.tenant, { outletId: r.outlet.id, source: "staff", openedBy: r.user.id, orderType: "takeaway", guestName, items: [{ menuItemId: r.dish.id, quantity }] });
    return { id, bill: await issueBill(r.tenant, r.actor, id) };
  };
  const pay = async ({ id, bill }: Awaited<ReturnType<typeof sell>>) => {
    await recordPayment(r.actor, id, { method: "cash", amount: Number(bill.total) });
    return (await getPaymentsForOrder(id))[0].payment;
  };
  const paid = await sell(1);
  const first = await pay(paid);
  await reversePayment(r.actor, paid.id, first.id, "wrong bill");
  await recordPayment(r.actor, paid.id, { method: "upi", amount: Number(paid.bill.total) });
  const refunded = await sell(2);
  const payment = await pay(refunded);
  await refundPayment(r.tenant, r.actor, refunded.id, payment.id, { method: "cash", amount: 50.01, reason: "cold" });
  const wrong = await sell(3, "=HYPERLINK(1)");
  await voidBill(r.tenant, r.actor, wrong.id, "wrong & <typed>");
  const today = businessDate(TZ);
  const file = (name: Parameters<typeof buildExport>[0], from = today, to = today) => buildExport(name, { outletId: r.outlet.id, timeZone: TZ, from, to });
  return { ...r, file, bills: [paid.bill, refunded.bill, wrong.bill] };
}

describe("files for the accountant", () => {
  it("cannot smuggle a formula into a spreadsheet, and keeps numbers as numbers", () => {
    expect(csv(["a"], [["=1+1"], [" @x"], ["-5"], [-5], ['say "hi", now'], [null]])).toBe(
      '\uFEFFa\r\n\'=1+1\r\n\' @x\r\n\'-5\r\n-5\r\n"say ""hi"", now"\r\n\r\n',
    );
  });

  it("puts every bill, payment and credit note into its table", async () => {
    const day = await busyDay();
    const table = async (name: Parameters<typeof day.file>[0]) => (await day.file(name)).trim().split("\r\n").slice(1);
    const bills = await table("bills.csv");
    expect(bills).toHaveLength(3);
    expect(bills[2]).toContain("'=HYPERLINK(1)");
    expect(await table("payments.csv")).toHaveLength(5);
    const notes = await table("credit-notes.csv");
    expect(notes).toHaveLength(2);
    expect(notes[1]).toContain("50.01");
    expect(await table("purchases.csv")).toHaveLength(0);
  });

  it("gives Tally vouchers that balance and add up to the real sales", async () => {
    const day = await busyDay();
    const vouchers = (await day.file("tally-vouchers.xml")).split("</VOUCHER>").slice(0, -1);
    // 3 bills, 1 cancelled, 3 payments, 1 correction, a refund with its credit note.
    expect(vouchers).toHaveLength(10);
    const total = new Map<string, number>();
    for (const voucher of vouchers) {
      const entries = amounts(voucher);
      expect(entries.reduce((sum, [, a]) => sum + Math.round(a * 100), 0)).toBe(0);
      entries.forEach(([ledger, a]) => total.set(ledger, (total.get(ledger) ?? 0) + Math.round(a * 100)));
    }
    const [paid, refunded] = day.bills.map((b) => Math.round(Number(b.total) * 100));
    expect(Math.abs(total.get("Restaurant Guests") ?? 0)).toBe(0);
    expect(total.get("UPI Receipts")).toBe(-paid);
    expect(total.get("Restaurant Cash")).toBe(-(refunded - 5001));
    expect(vouchers.join("")).toContain("wrong &amp; &lt;typed&gt;");
    expect(await day.file("tally-ledgers.xml")).toContain('NAME="Restaurant Sales"');
  });

  it("only holds the days that were asked for", async () => {
    const day = await busyDay();
    expect((await day.file("bills.csv", "2020-01-01", "2020-01-31")).trim().split("\r\n")).toHaveLength(1);
  });

  it("balances with rounding and refuses what does not balance", () => {
    const entries = saleEntries({ taxable: "99.99", total: "105.00", taxLines: [{ rate: 0.05, taxable: "99.99", cgst: "2.50", sgst: "2.50" } as never] });
    expect(entries.reduce((sum, e) => sum + e.amount, 0)).toBe(0);
    expect(() => tallyVouchers([{ id: "1", type: "Sales", day: "2026-01-01", number: "1", note: "", entries: [{ ledger: "x", amount: 1 }] }])).toThrow("does not balance");
  });
});
