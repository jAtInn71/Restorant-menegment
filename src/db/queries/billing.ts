import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import { bills, orderItems, outlets, payments, users, type tenants } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { getLiveBill, getOrderMoney, lockOrder, orderTotals, recalculateOrder, type Order } from "@/db/queries/orders";
import { lockOpenShift } from "@/db/queries/shifts";
import { businessDate, financialYear, nextNumber, type Actor, type Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { fromPaise, toPaise } from "@/lib/money";
import { isUuid } from "@/lib/utils";

/** What staff can type in. "online" money is only ever recorded from the payment company's own answer. */
export type PaymentMethod = "cash" | "upi" | "card" | "other";
/** Nobody is acting when a guest pays online. */
export type MaybeActor = Omit<Actor, "userId"> & { userId: string | null };
export type BillTenant = Pick<typeof tenants.$inferSelect, "name" | "legalName" | "billFooter" | "timezone">;

/** GST allows at most 16 characters: a 3-letter prefix gives "ABC/26-27/00001", or "ABCC/…" for credit notes. */
export async function nextDocumentNumber(tx: Tx, outletId: string, kind: "bill" | "credit", timeZone: string) {
  const [outlet] = await tx.select().from(outlets).where(eq(outlets.id, outletId));
  const year = financialYear(businessDate(timeZone));
  const number = await nextNumber(tx, outletId, kind, year);
  return `${outlet.billPrefix}${kind === "credit" ? "C" : ""}/${year}/${String(number).padStart(5, "0")}`;
}

/** Freezes the order into a numbered bill. */
export async function issueBill(
  tenant: BillTenant,
  actor: Actor,
  orderId: string,
  customer: { name?: string; gstin?: string } = {},
) {
  return db.transaction((tx) => issueBillIn(tx, tenant, actor, orderId, customer));
}

export async function issueBillIn(
  tx: Tx,
  tenant: BillTenant,
  actor: MaybeActor,
  orderId: string,
  customer: { name?: string; gstin?: string } = {},
) {
  const order = await lockOrder(tx, actor, orderId);
  if (order.status === "cancelled") throw new AppError("This order was cancelled");
  const existing = await getLiveBill(tx, orderId);
  if (existing) return existing;
  if ((await getOrderMoney(tx, orderId)).received > 0) throw new AppError("This order was already paid");

  const items = await tx
    .select()
    .from(orderItems)
    .where(and(eq(orderItems.orderId, orderId), ne(orderItems.status, "voided")))
    .orderBy(asc(orderItems.createdAt), asc(orderItems.id));
  const totals = orderTotals(order, items);
  const [outlet] = await tx.select().from(outlets).where(eq(outlets.id, actor.outletId));

  const [bill] = await tx
    .insert(bills)
    .values({
      tenantId: actor.tenantId,
      outletId: actor.outletId,
      orderId,
      billNumber: await nextDocumentNumber(tx, actor.outletId, "bill", tenant.timezone),
      seller: {
        name: tenant.name,
        legalName: tenant.legalName,
        address: outlet.address,
        phone: outlet.phone,
        gstin: outlet.gstin,
        fssaiNumber: outlet.fssaiNumber,
        footer: tenant.billFooter,
      },
      customerName: customer.name || order.guestName,
      customerPhone: order.guestPhone,
      customerGstin: customer.gstin || null,
      lines: items.map((i) => ({
        name: i.nameSnapshot,
        details: i.modifiers.map((m) => m.name).join(", ") || null,
        quantity: i.quantity,
        price: i.priceSnapshot,
        amount: fromPaise(toPaise(i.priceSnapshot) * i.quantity),
      })),
      taxLines: totals.taxLines
        .filter((l) => l.basisPoints > 0)
        .map((l) => ({
          rate: l.basisPoints / 10_000,
          taxable: fromPaise(l.taxable),
          cgst: fromPaise(l.half),
          sgst: fromPaise(l.half),
        })),
      pricesIncludeTax: order.pricesIncludeTax,
      subtotal: fromPaise(totals.subtotal),
      discount: fromPaise(totals.discount),
      deliveryCharge: fromPaise(totals.delivery),
      taxable: fromPaise(totals.taxable),
      tax: fromPaise(totals.tax),
      roundOff: fromPaise(totals.roundOff),
      total: fromPaise(totals.total),
      issuedBy: actor.userId,
    })
    .returning();
  await logAudit(tx, actor, "bill.issue", `Made bill ${bill.billNumber} for ₹${bill.total}`, orderId);
  await recalculateOrder(tx, orderId);
  return bill;
}

export async function voidBill(tenant: BillTenant, actor: Actor, orderId: string, reason: string) {
  return db.transaction(async (tx) => {
    await lockOrder(tx, actor, orderId);
    const bill = await getLiveBill(tx, orderId);
    if (!bill) throw new AppError("There is no bill to void");
    if ((await getOrderMoney(tx, orderId)).received > 0) {
      throw new AppError("This bill has payments. Refund them, or undo them if they were entered wrongly");
    }
    const creditNoteNumber = await nextDocumentNumber(tx, actor.outletId, "credit", tenant.timezone);
    await tx
      .update(bills)
      .set({ voidedAt: new Date(), voidedBy: actor.userId, voidReason: reason, creditNoteNumber })
      .where(eq(bills.id, bill.id));
    await logAudit(
      tx,
      actor,
      "bill.void",
      `Voided bill ${bill.billNumber} (₹${bill.total}) with credit note ${creditNoteNumber}: ${reason}`,
      orderId,
    );
    return recalculateOrder(tx, orderId);
  });
}

async function findByKey(tx: Tx, order: Order, requestKey: string | undefined) {
  if (!requestKey) return null;
  const [row] = await tx
    .select()
    .from(payments)
    .where(and(eq(payments.orderId, order.id), eq(payments.requestKey, requestKey)));
  return row ?? null;
}

export async function recordPayment(
  actor: Actor,
  orderId: string,
  input: { method: PaymentMethod; amount: number; reference?: string; requestKey?: string },
) {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, actor, orderId);
    if (await findByKey(tx, order, input.requestKey)) return order;
    const bill = await getLiveBill(tx, orderId);
    if (!bill) throw new AppError("Make the bill before taking payment");
    const shift = await lockOpenShift(tx, actor.outletId, "share");

    const amount = toPaise(input.amount);
    const due = toPaise(bill.total) - (await getOrderMoney(tx, orderId)).received;
    if (due <= 0) throw new AppError("This bill is already paid");
    if (!(amount > 0) || amount > due) throw new AppError(`Enter an amount up to ₹${fromPaise(due)}`);

    await tx.insert(payments).values({
      tenantId: actor.tenantId,
      outletId: actor.outletId,
      orderId,
      billId: bill.id,
      shiftId: shift.id,
      method: input.method,
      amount: fromPaise(amount),
      reference: input.reference || null,
      receivedBy: actor.userId,
      requestKey: input.requestKey,
    });
    // Guests at a paid table have their food; do not make staff tap every dish.
    if (amount === due && order.orderType === "dine_in") {
      await tx
        .update(orderItems)
        .set({ status: "served", servedAt: new Date() })
        .where(and(eq(orderItems.orderId, orderId), eq(orderItems.status, "ready")));
    }
    return recalculateOrder(tx, orderId);
  });
}

async function lockPayment(tx: Tx, order: Order, paymentId: string) {
  const rows = await tx
    .select()
    .from(payments)
    .where(eq(payments.orderId, order.id));
  const payment = rows.find((p) => p.id === paymentId && p.kind === "payment");
  if (!payment) throw new AppError("This payment was not found");
  const linked = rows.filter((p) => p.originalPaymentId === paymentId);
  if (linked.some((p) => p.kind === "reversal")) throw new AppError("This payment was already undone");
  return { payment, refunded: linked.reduce((sum, p) => sum + toPaise(p.amount), 0) };
}

/** Undoes a payment entered by mistake (wrong amount or method). The bill becomes due again. */
export async function reversePayment(actor: Actor, orderId: string, paymentId: string, reason: string) {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, actor, orderId);
    const { payment, refunded } = await lockPayment(tx, order, paymentId);
    if (payment.method === "online") throw new AppError("An online payment really arrived, so it cannot be undone. Give it back instead");
    const shift = await lockOpenShift(tx, actor.outletId, "share");
    if (refunded > 0) throw new AppError("This payment was partly refunded, so it cannot be undone");
    if (payment.shiftId !== shift.id) throw new AppError("That shift is closed. Use a refund instead");
    await tx.insert(payments).values({
      tenantId: actor.tenantId,
      outletId: actor.outletId,
      orderId,
      billId: payment.billId,
      shiftId: shift.id,
      kind: "reversal",
      method: payment.method,
      amount: payment.amount,
      originalPaymentId: payment.id,
      reason,
      receivedBy: actor.userId,
    });
    await logAudit(
      tx,
      actor,
      "payment.reverse",
      `Undid a ${payment.method} payment of ₹${payment.amount} entered wrongly: ${reason}`,
      orderId,
    );
    return recalculateOrder(tx, orderId);
  });
}

/** Works from running totals, so refunding everything returns exactly the bill's tax. All in paise. */
export function refundTax(bill: Pick<typeof bills.$inferSelect, "tax" | "total">, before: number, amount: number) {
  const upTo = (paise: number) => Math.round((toPaise(bill.tax) * paise) / toPaise(bill.total));
  return upTo(before + amount) - upTo(before);
}

/** Gives money back to the customer for all or part of a payment, with a credit note. */
export async function refundPayment(
  tenant: BillTenant,
  actor: Actor,
  orderId: string,
  paymentId: string,
  input: { amount: number; method: PaymentMethod; reason: string; requestKey?: string },
) {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, actor, orderId);
    if (await findByKey(tx, order, input.requestKey)) return order;
    const { payment, refunded } = await lockPayment(tx, order, paymentId);
    const bill = await getLiveBill(tx, orderId);
    if (!bill) throw new AppError("This payment is from before bills were recorded, so it cannot be refunded here");
    // Otherwise the guest would get cash back while the restaurant's Razorpay account keeps showing the full sale.
    if (payment.method === "online") throw new AppError("This was paid online, so it goes back online");
    const money = await getOrderMoney(tx, orderId);
    if (money.received < toPaise(bill.total)) {
      throw new AppError("The bill is not fully paid yet. Undo the payment instead");
    }
    const shift = await lockOpenShift(tx, actor.outletId, "share");

    const amount = toPaise(input.amount);
    const left = toPaise(payment.amount) - refunded;
    if (left <= 0) throw new AppError("This payment was already refunded");
    if (!(amount > 0) || amount > left) throw new AppError(`Enter an amount up to ₹${fromPaise(left)}`);

    const tax = refundTax(bill, money.refunded, amount);
    const creditNoteNumber = await nextDocumentNumber(tx, actor.outletId, "credit", tenant.timezone);
    await tx.insert(payments).values({
      tenantId: actor.tenantId,
      outletId: actor.outletId,
      orderId,
      billId: bill.id,
      shiftId: shift.id,
      kind: "refund",
      method: input.method,
      amount: fromPaise(amount),
      taxAmount: fromPaise(tax),
      originalPaymentId: payment.id,
      reason: input.reason,
      creditNoteNumber,
      receivedBy: actor.userId,
      requestKey: input.requestKey,
    });
    await logAudit(
      tx,
      actor,
      "payment.refund",
      `Refunded ₹${fromPaise(amount)} by ${input.method} with credit note ${creditNoteNumber}: ${input.reason}`,
      orderId,
    );
    return recalculateOrder(tx, orderId);
  });
}

export async function getPaymentsForOrder(orderId: string) {
  return db
    .select({ payment: payments, receivedByName: users.name })
    .from(payments)
    .leftJoin(users, eq(users.id, payments.receivedBy))
    .where(eq(payments.orderId, orderId))
    .orderBy(asc(payments.createdAt));
}

export async function getBillsForOrder(orderId: string) {
  return db.select().from(bills).where(eq(bills.orderId, orderId)).orderBy(asc(bills.issuedAt));
}

export async function getBill(tenantId: string, outletIds: string[], billId: string) {
  if (!isUuid(billId)) return null;
  const [bill] = await db
    .select()
    .from(bills)
    .where(and(eq(bills.id, billId), eq(bills.tenantId, tenantId), inArray(bills.outletId, outletIds)));
  return bill ?? null;
}
