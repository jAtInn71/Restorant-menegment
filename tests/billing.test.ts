import { describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { cashShifts, payments, tables } from "@/db/schema";
import { getAuditLogs } from "@/db/queries/audit";
import {
  getPaymentsForOrder, issueBill, recordPayment, refundPayment, reversePayment, voidBill,
} from "@/db/queries/billing";
import { addItems, advanceItems, cancelOrder, createOrder, getOrderById, setDiscount } from "@/db/queries/orders";
import { getDailyReport } from "@/db/queries/reports";
import { closeShift, getShiftTotals, openShift } from "@/db/queries/shifts";
import { businessDate, financialYear } from "@/db/tx";
import { calculateTotals } from "@/lib/money";
import { makeDish, makeRestaurant, openTestShift } from "./helpers";

const TZ = "Asia/Kolkata";
type Restaurant = Awaited<ReturnType<typeof makeRestaurant>>;
const seat = (r: Restaurant, quantity = 2) =>
  createOrder(r.tenant, {
    outletId: r.outlet.id, source: "staff", orderType: "dine_in", tableId: r.table.id,
    items: [{ menuItemId: r.dish.id, quantity }],
  });
async function billed(values = {}) {
  const r = await makeRestaurant(values);
  const shift = await openTestShift(r.actor, "500");
  const order = await seat(r);
  const bill = await issueBill(r.tenant, r.actor, order.id);
  return { ...r, shift, order, bill };
}
const report = (r: Restaurant) => getDailyReport(r.outlet.id, TZ, businessDate(TZ));

describe("bill arithmetic", () => {
  it("splits a discount over tax rates and always adds up", () => {
    for (let i = 1; i <= 400; i++) {
      const lines = [
        { price: (i * 7.77).toFixed(2), quantity: 1 + (i % 4), taxRate: 0.05 },
        { price: (i * 3.33).toFixed(2), quantity: 2, taxRate: 0.18 },
        { price: "19.99", quantity: 1, taxRate: 0 },
      ];
      for (const pricesIncludeTax of [false, true]) {
        const t = calculateTotals(lines, { pricesIncludeTax, roundOff: true, discount: { type: "percent", value: i % 101 } });
        const net = t.subtotal - t.discount;
        expect(t.taxable + (pricesIncludeTax ? t.tax : 0)).toBe(net);
        expect(t.tax).toBe(t.taxLines.reduce((s, l) => s + 2 * l.half, 0));
        expect(t.taxable + t.tax + t.roundOff).toBe(t.total);
        expect(t.total % 100).toBe(0);
        expect(Math.abs(t.roundOff)).toBeLessThanOrEqual(50);
      }
    }
  });

  it("takes tax out of tax-inclusive prices", () => {
    expect(calculateTotals([{ price: 105, quantity: 1, taxRate: 0.05 }], { pricesIncludeTax: true })).toMatchObject({
      subtotal: 10500, taxable: 10000, tax: 500, total: 10500,
    });
  });

  it("never discounts below zero", () => {
    expect(calculateTotals([{ price: 10, quantity: 1, taxRate: 0.05 }], { discount: { type: "amount", value: 50 } })).toMatchObject({
      discount: 1000, tax: 0, total: 0,
    });
  });
});

it("knows India's financial year", () => {
  expect(financialYear("2026-12-24")).toBe("26-27");
  expect(financialYear("2027-03-31")).toBe("26-27");
  expect(financialYear("2027-04-01")).toBe("27-28");
  expect(financialYear("2099-04-01")).toBe("99-00");
});

it("runs a full restaurant day", async () => {
  const r = await makeRestaurant();
  await openShift(r.actor, 1000);
  await expect(openShift(r.actor, 1)).rejects.toThrow("already open");

  const { id } = await seat(r);
  await addItems(r.tenant, r.actor, id, [{ menuItemId: r.dish.id, quantity: 1 }]);
  await advanceItems(r.actor, id, "preparing");
  await advanceItems(r.actor, id, "ready");
  await expect(recordPayment(r.actor, id, { method: "cash", amount: 100 })).rejects.toThrow("Make the bill");

  const bill = await issueBill(r.tenant, r.actor, id, { name: "Asha", gstin: "29ABCDE1234F1Z5" });
  const year = financialYear(businessDate(TZ));
  expect(bill).toMatchObject({ billNumber: `A/${year}/00001`, subtotal: "300.00", tax: "15.00", total: "315.00", customerName: "Asha" });
  expect(bill.taxLines).toEqual([{ rate: 0.05, taxable: "300.00", cgst: "7.50", sgst: "7.50" }]);

  expect((await recordPayment(r.actor, id, { method: "cash", amount: 115 })).paymentStatus).toBe("partial");
  await expect(recordPayment(r.actor, id, { method: "upi", amount: 200.01 })).rejects.toThrow("up to ₹200.00");
  expect(await recordPayment(r.actor, id, { method: "upi", amount: 200 })).toMatchObject({ paymentStatus: "paid", status: "completed" });
  expect((await db.select().from(tables).where(eq(tables.id, r.table.id)))[0].status).toBe("cleaning");

  await expect(closeShift(r.actor, 1100)).rejects.toThrow("₹15.00 less");
  expect(await closeShift(r.actor, 1115)).toMatchObject({ expectedCash: "1115.00", countedCash: "1115.00" });
  await expect(closeShift(r.actor, 1115)).rejects.toThrow("No shift is open");

  expect(await report(r)).toMatchObject({
    billCount: 1, billed: 31500, netSales: 31500, netTax: 1500, received: 31500,
    taxByRate: [{ rate: 0.05, taxable: 30000, cgst: 750, sgst: 750 }],
  });
});

describe("a bill", () => {
  it("locks the order, survives menu changes, and gets a new number after a void", async () => {
    const r = await billed();
    await expect(addItems(r.tenant, r.actor, r.order.id, [{ menuItemId: r.dish.id, quantity: 1 }])).rejects.toThrow("Void it first");
    await expect(setDiscount(r.actor, r.order.id, { type: "amount", value: 1, reason: "late" })).rejects.toThrow("Void it first");
    await expect(cancelOrder(TZ, r.actor, r.order.id, "left")).rejects.toThrow("Void the bill first");
    expect((await issueBill(r.tenant, r.actor, r.order.id)).id).toBe(r.bill.id);

    await voidBill(r.tenant, r.actor, r.order.id, "wrong items");
    await addItems(r.tenant, r.actor, r.order.id, [{ menuItemId: r.dish.id, quantity: 1 }]);
    const second = await issueBill(r.tenant, r.actor, r.order.id);
    expect(second.billNumber).toMatch(/00002$/);
    expect(await report(r)).toMatchObject({ billCount: 2, billed: 52500, voidedTotal: 21000, netSales: 31500, netTax: 1500 });
  });

  it("numbers simultaneous bills without gaps or repeats", async () => {
    const r = await makeRestaurant();
    const made = await Promise.all(Array.from({ length: 6 }, () =>
      createOrder(r.tenant, { outletId: r.outlet.id, source: "staff", orderType: "takeaway", items: [{ menuItemId: r.dish.id, quantity: 1 }] })));
    const bills = await Promise.all(made.map((o) => issueBill(r.tenant, r.actor, o.id)));
    expect(bills.map((b) => Number(b.billNumber.slice(-5))).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(Math.max(...bills.map((b) => b.billNumber.length))).toBeLessThanOrEqual(16);
  });

  it("with nothing to pay is settled at once", async () => {
    const r = await makeRestaurant();
    const { id } = await seat(r);
    await setDiscount(r.actor, id, { type: "percent", value: 100, reason: "owner's guest" });
    await issueBill(r.tenant, r.actor, id);
    await advanceItems(r.actor, id, "ready");
    expect(await advanceItems(r.actor, id, "served")).toMatchObject({ status: "completed", paymentStatus: "paid" });
  });

  it("keeps the tax rules the order was opened with", async () => {
    const r = await makeRestaurant();
    const { id } = await seat(r);
    await makeDish(r.tenant.id);
    const changed = { ...r.tenant, taxRate: "0.1800", pricesIncludeTax: true };
    await addItems(changed, r.actor, id, [{ menuItemId: r.dish.id, quantity: 1 }]);
    const bill = await issueBill(changed, r.actor, id);
    expect(bill).toMatchObject({ pricesIncludeTax: false, tax: "28.00", total: "328.00" });
  });
});

describe("payments", () => {
  it("need an open shift", async () => {
    const r = await makeRestaurant();
    const { id } = await seat(r);
    await issueBill(r.tenant, r.actor, id);
    await expect(recordPayment(r.actor, id, { method: "cash", amount: 210 })).rejects.toThrow("Open a shift");
  });

  it("count once when tapped twice, and never exceed the bill when two cashiers pay at once", async () => {
    const r = await billed();
    const tap = () => recordPayment(r.actor, r.order.id, { method: "cash", amount: 10, requestKey: "tap-tap-tap" });
    await Promise.all([tap(), tap()]);
    expect(await getPaymentsForOrder(r.order.id)).toHaveLength(1);
    const results = await Promise.allSettled([0, 1].map(() => recordPayment(r.actor, r.order.id, { method: "upi", amount: 200 })));
    expect(results.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("entered wrongly can be undone, which makes the bill due again", async () => {
    const r = await billed();
    await recordPayment(r.actor, r.order.id, { method: "cash", amount: 210 });
    const [{ payment }] = await getPaymentsForOrder(r.order.id);
    await expect(voidBill(r.tenant, r.actor, r.order.id, "oops")).rejects.toThrow("has payments");
    expect((await reversePayment(r.actor, r.order.id, payment.id, "was UPI")).paymentStatus).toBe("pending");
    await expect(reversePayment(r.actor, r.order.id, payment.id, "again")).rejects.toThrow("already undone");
    await recordPayment(r.actor, r.order.id, { method: "upi", amount: 210 });
    expect(await getShiftTotals(db, r.shift.id)).toEqual({ cash: 0, upi: 21000, card: 0, other: 0 });
  });

  it("can be refunded in parts up to what was paid, returning exactly the bill's tax", async () => {
    const r = await billed();
    await recordPayment(r.actor, r.order.id, { method: "cash", amount: 210 });
    const [{ payment }] = await getPaymentsForOrder(r.order.id);
    const refund = (amount: number) =>
      refundPayment(r.tenant, r.actor, r.order.id, payment.id, { amount, method: "cash", reason: "cold food" });
    await refund(33.33);
    await expect(refund(176.68)).rejects.toThrow("up to ₹176.67");
    expect((await refund(176.67)).paymentStatus).toBe("refunded");
    await expect(refund(1)).rejects.toThrow("already refunded");
    expect(await report(r)).toMatchObject({ refunded: 21000, refundedTax: 1000, netSales: 0, netTax: 0, received: 0 });
    expect(await closeShift(r.actor, 500)).toMatchObject({ expectedCash: "500.00" });
    expect((await cancelOrder(TZ, r.actor, r.order.id, "sent back")).status).toBe("cancelled");
  });

  it("block cancelling until refunded, and cannot be touched from another restaurant", async () => {
    const [r, other] = [await billed(), await billed()];
    await recordPayment(r.actor, r.order.id, { method: "cash", amount: 210 });
    await expect(cancelOrder(TZ, r.actor, r.order.id, "left")).rejects.toThrow("Refund the payment first");
    const [{ payment }] = await getPaymentsForOrder(r.order.id);
    await expect(recordPayment(other.actor, r.order.id, { method: "cash", amount: 1 })).rejects.toThrow("not found");
    await expect(reversePayment(other.actor, other.order.id, payment.id, "nope")).rejects.toThrow("payment was not found");
    await expect(issueBill(other.tenant, other.actor, r.order.id)).rejects.toThrow("not found");
  });
});

it("never lets a payment land in a shift after its cash was counted", async () => {
  const r = await billed();
  const pending: Promise<unknown>[] = [];
  // Hold the shift row so closing and paying pile up behind it, closing first.
  await db.transaction(async (tx) => {
    await tx.select().from(cashShifts).where(eq(cashShifts.id, r.shift.id)).for("update");
    const waiting = (n: number) => vi.waitFor(async () => {
      const { rows } = await db.execute(sql`
        SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'
          AND query ILIKE '%cash_shifts%'`);
      expect(rows.length).toBeGreaterThanOrEqual(n);
    }, 5000);
    pending.push(closeShift(r.actor, 500));
    await waiting(1);
    pending.push(recordPayment(r.actor, r.order.id, { method: "cash", amount: 210 }));
    await waiting(2);
  });
  const [closed, paid] = await Promise.allSettled(pending);
  expect((await getShiftTotals(db, r.shift.id)).cash).toBe(0);
  expect([closed.status, paid.status]).toEqual(["fulfilled", "rejected"]);
});

it("keeps an activity log of sensitive actions with who did them", async () => {
  const r = await billed();
  await voidBill(r.tenant, r.actor, r.order.id, "wrong table");
  const logs = await getAuditLogs(r.tenant.id, { limit: 10 });
  expect(logs.map((l) => l.log.action)).toEqual(["bill.void", "bill.issue"]);
  expect(logs[0]).toMatchObject({ userEmail: r.user.email, log: { summary: expect.stringContaining("wrong table") } });
});

it("treats an order paid before bills existed as settled", async () => {
  const r = await makeRestaurant();
  const { id } = await seat(r);
  await db.insert(payments).values({ tenantId: r.tenant.id, outletId: r.outlet.id, orderId: id, method: "other", amount: "210.00" });
  await advanceItems(r.actor, id, "ready");
  expect((await advanceItems(r.actor, id, "served"))?.status).toBe("completed");
  await expect(issueBill(r.tenant, r.actor, id)).rejects.toThrow("already paid");
  expect((await getOrderById(r.tenant.id, id))?.bill).toBeNull();
});
