import { and, eq, gte, isNotNull, lt, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { bills, cashShifts, orders, payments, users } from "@/db/schema";
import { toPaise, type TaxLine } from "@/lib/money";

/** Everything in the day report that is money is in paise. */
export async function getDailyReport(outletId: string, timeZone: string, day: string) {
  const start = sql`(${day}::date::timestamp AT TIME ZONE ${timeZone})`;
  const end = sql`((${day}::date + 1)::timestamp AT TIME ZONE ${timeZone})`;
  const onDay = (column: PgColumn): SQL => and(gte(column, start), lt(column, end))!;

  const [issued, voided, money, shifts, [cancelled]] = await Promise.all([
    db.select().from(bills).where(and(eq(bills.outletId, outletId), onDay(bills.issuedAt))),
    db.select().from(bills).where(and(eq(bills.outletId, outletId), onDay(bills.voidedAt))),
    db.select().from(payments).where(and(eq(payments.outletId, outletId), onDay(payments.createdAt))),
    db
      .select({ shift: cashShifts, openedByName: users.name })
      .from(cashShifts)
      .leftJoin(users, eq(users.id, cashShifts.openedBy))
      .where(and(eq(cashShifts.outletId, outletId), isNotNull(cashShifts.closedAt), onDay(cashShifts.closedAt)))
      .orderBy(cashShifts.closedAt),
    db
      .select({ count: sql<string>`COUNT(*)`, total: sql<string>`COALESCE(SUM(${orders.total}), 0)` })
      .from(orders)
      .where(and(eq(orders.outletId, outletId), eq(orders.status, "cancelled"), onDay(orders.updatedAt))),
  ]);

  const sum = (rows: Record<string, unknown>[], key: string) =>
    rows.reduce((total, row) => total + toPaise(row[key] as string), 0);
  const refunds = money.filter((p) => p.kind === "refund");

  // A credit note counts on the day it is made, even for an older bill, so a
  // closed day's figures never change afterwards.
  const taxByRate = new Map<number, { taxable: number; cgst: number; sgst: number }>();
  const addTax = (lines: TaxLine[], sign: 1 | -1) => {
    for (const line of lines) {
      const row = taxByRate.get(line.rate) ?? { taxable: 0, cgst: 0, sgst: 0 };
      row.taxable += sign * toPaise(line.taxable);
      row.cgst += sign * toPaise(line.cgst);
      row.sgst += sign * toPaise(line.sgst);
      taxByRate.set(line.rate, row);
    }
  };
  issued.forEach((b) => addTax(b.taxLines, 1));
  voided.forEach((b) => addTax(b.taxLines, -1));

  const methods = (["cash", "upi", "card", "online", "other"] as const).map((method) => {
    const of = (kind: string) => sum(money.filter((p) => p.method === method && p.kind === kind), "amount");
    const received = of("payment") - of("reversal");
    const refunded = of("refund");
    return { method, received, refunded, net: received - refunded };
  });

  const billed = sum(issued, "total");
  const voidedTotal = sum(voided, "total");
  const refunded = sum(refunds, "amount");
  return {
    billCount: issued.length,
    subtotal: sum(issued, "subtotal"),
    discount: sum(issued, "discount"),
    tax: sum(issued, "tax"),
    roundOff: sum(issued, "roundOff"),
    billed,
    voidedCount: voided.length,
    voidedTotal,
    voidedTax: sum(voided, "tax"),
    refundCount: refunds.length,
    refunded,
    refundedTax: sum(refunds, "taxAmount"),
    netSales: billed - voidedTotal - refunded,
    netTax: sum(issued, "tax") - sum(voided, "tax") - sum(refunds, "taxAmount"),
    taxByRate: [...taxByRate].sort(([a], [b]) => a - b).map(([rate, row]) => ({ rate, ...row })),
    methods,
    received: methods.reduce((total, m) => total + m.net, 0),
    shifts,
    cancelledCount: Number(cancelled.count),
    cancelledTotal: toPaise(cancelled.total),
  };
}
