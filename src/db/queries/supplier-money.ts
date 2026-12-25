import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  outlets,
  purchaseOrderLines,
  purchaseOrders,
  subscriptions,
  supplierBillLines,
  supplierBills,
  supplierConnections,
  supplierDeliveries,
  supplierDeliveryLines,
  supplierOrganizations,
  supplierPayments,
  supplierProducts,
  suppliers,
  tenants,
  type InvoiceParty,
} from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { queueEmail } from "@/db/queries/emails";
import { lockSupplierDelivery, type SupplierDelivery, type SupplierDeliveryLine } from "@/db/queries/supplier-deliveries";
import { mailRestaurant } from "@/db/queries/supplier-orders";
import { nextSupplierNumber, type SupplierActor } from "@/db/queries/supplier-organizations";
import { businessDate, lockRequest, type Actor, type Tx } from "@/db/tx";
import { addDays } from "@/lib/day";
import { AppError } from "@/lib/errors";
import { siteUrl } from "@/lib/mail";
import { fromPaise, toPaise } from "@/lib/money";
import { lineAmount } from "@/lib/stock";
import { splitGst, SUPPLIER_TIME_ZONE, type SUPPLIER_PAYMENT_METHODS } from "@/lib/supplier";

export type SupplierBill = typeof supplierBills.$inferSelect;
export type SupplierPayment = typeof supplierPayments.$inferSelect;

const today = () => businessDate(SUPPLIER_TIME_ZONE);

// ============ What is owed ============

export type Balance = {
  connectionId: string;
  /** Paise. Invoices less credit notes and confirmed payments; below zero is paid in advance. */
  due: number;
  /** The part of it that should have been paid before today. */
  late: number;
  /** Agreed or delivered goods without an invoice yet. */
  notInvoiced: number;
  /** What counts against the credit limit. */
  used: number;
};

/** One order can be left out, to ask what the balance would be without it. */
export async function getBalances(tx: Pick<Tx, "execute">, connectionIds: string[], withoutOrderId?: string): Promise<Balance[]> {
  if (connectionIds.length === 0) return [];
  const ids = sql.join(connectionIds.map((id) => sql`${id}::uuid`), sql`, `);
  const { rows } = await tx.execute<Record<"id" | "billed" | "paid" | "not_late" | "not_invoiced", string>>(sql`
    SELECT c.id,
      COALESCE((SELECT SUM(CASE b.kind WHEN 'invoice' THEN b.total ELSE -b.total END) FROM supplier_bills b WHERE b.connection_id = c.id), 0) AS billed,
      COALESCE((SELECT SUM(p.amount) FROM supplier_payments p
        WHERE p.connection_id = c.id AND p.status = 'confirmed' AND p.reversed_at IS NULL), 0) AS paid,
      COALESCE((SELECT SUM(GREATEST(b.total - COALESCE((SELECT SUM(n.total) FROM supplier_bills n WHERE n.invoice_id = b.id), 0), 0))
        FROM supplier_bills b WHERE b.connection_id = c.id AND b.kind = 'invoice' AND b.due_on >= ${today()}::date), 0) AS not_late,
      COALESCE((SELECT SUM(GREATEST(
          CASE WHEN o.status = 'received'
            THEN (SELECT SUM(ROUND(l.received_quantity * l.price, 2)) FROM purchase_order_lines l WHERE l.order_id = o.id)
            ELSE o.total END
          - COALESCE((SELECT SUM(CASE b.kind WHEN 'invoice' THEN b.total ELSE -b.total END)
              FROM supplier_bills b JOIN supplier_deliveries d ON d.id = b.delivery_id WHERE d.purchase_order_id = o.id), 0), 0))
        FROM purchase_orders o
        WHERE o.connection_id = c.id AND o.supplier_status IN ('accepted', 'changed') AND o.status <> 'cancelled'
          AND o.id IS DISTINCT FROM ${withoutOrderId ?? null}::uuid), 0) AS not_invoiced
    FROM supplier_connections c WHERE c.id IN (${ids})`);
  return rows.map((row) => {
    const due = toPaise(row.billed) - toPaise(row.paid);
    const notInvoiced = toPaise(row.not_invoiced);
    return { connectionId: row.id, due, late: Math.max(due - toPaise(row.not_late), 0), notInvoiced, used: due + notInvoiced };
  });
}

// ============ Invoices and credit notes ============

type BilledLine = typeof supplierBillLines.$inferSelect & { kind: SupplierBill["kind"] };

/**
 * What is still to be put on paper for one delivery. An invoice asks for goods
 * that were sent, or after receiving, for what was accepted. If more was
 * invoiced than that, a credit note gives the difference back. Amounts are
 * differences too, so an invoice and its credit note cancel out to the paisa.
 */
export function openAmounts(delivery: Pick<SupplierDelivery, "status">, lines: SupplierDeliveryLine[], billed: BilledLine[]) {
  const rows = lines.map((line) => {
    const wanted = delivery.status === "cancelled" ? "0" : delivery.status === "received" ? (line.acceptedQuantity ?? "0") : line.quantity;
    let [quantity, amount] = [Math.round(Number(wanted) * 1000), lineAmount(wanted, line.price)];
    for (const b of billed.filter((x) => x.deliveryLineId === line.id)) {
      const sign = b.kind === "invoice" ? 1 : -1;
      quantity -= sign * Math.round(Number(b.quantity) * 1000);
      amount -= sign * toPaise(b.amount);
    }
    return { line, quantity: quantity / 1000, amount };
  });
  const back = rows.filter((r) => r.quantity < 0).map((r) => ({ ...r, quantity: -r.quantity, amount: -r.amount }));
  return { invoice: rows.filter((r) => r.quantity > 0), credit_note: back };
}

async function billedLines(tx: Pick<Tx, "select">, deliveryIds: string[]): Promise<(BilledLine & { deliveryId: string })[]> {
  if (deliveryIds.length === 0) return [];
  const rows = await tx
    .select({ line: supplierBillLines, kind: supplierBills.kind, deliveryId: supplierBills.deliveryId })
    .from(supplierBillLines)
    .innerJoin(supplierBills, eq(supplierBills.id, supplierBillLines.billId))
    .where(inArray(supplierBills.deliveryId, deliveryIds))
    .orderBy(asc(supplierBills.createdAt));
  return rows.map(({ line, ...rest }) => ({ ...line, ...rest }));
}

export async function getOpenAmounts(deliveries: { delivery: SupplierDelivery; lines: { line: SupplierDeliveryLine }[] }[]) {
  const billed = await billedLines(db, deliveries.map((d) => d.delivery.id));
  return new Map(
    deliveries.map(({ delivery, lines }) => [
      delivery.id,
      openAmounts(delivery, lines.map((l) => l.line), billed.filter((b) => b.deliveryId === delivery.id)),
    ]),
  );
}

export type BillInput = {
  /** GST percentage as a fraction ("0.0500") for each delivery line. Only for invoices. */
  gstRates?: Record<string, string>;
  note: string | null;
  requestKey?: string;
};

export async function createBill(actor: SupplierActor, deliveryId: string, kind: SupplierBill["kind"], input: BillInput) {
  return db.transaction(async (tx) => {
    await lockRequest(tx, actor.organizationId, input.requestKey);
    if (input.requestKey) {
      const [existing] = await tx
        .select()
        .from(supplierBills)
        .where(and(eq(supplierBills.organizationId, actor.organizationId), eq(supplierBills.requestKey, input.requestKey)));
      if (existing) return existing;
    }
    const { order, delivery } = await lockSupplierDelivery(tx, actor, deliveryId);
    const deliveryLines = await tx
      .select({ line: supplierDeliveryLines, hsnCode: supplierProducts.hsnCode })
      .from(supplierDeliveryLines)
      .innerJoin(purchaseOrderLines, eq(purchaseOrderLines.id, supplierDeliveryLines.orderLineId))
      .leftJoin(supplierProducts, eq(supplierProducts.id, purchaseOrderLines.productId))
      .where(eq(supplierDeliveryLines.deliveryId, deliveryId))
      .orderBy(asc(supplierDeliveryLines.sortOrder));
    const billed = await billedLines(tx, [deliveryId]);
    const open = openAmounts(delivery, deliveryLines.map((l) => l.line), billed)[kind];
    if (open.length === 0) {
      throw new AppError(kind === "invoice" ? "Everything on this delivery is already invoiced" : "There is nothing to give back for this delivery");
    }

    const [parties] = await tx
      .select({ company: supplierOrganizations, connection: supplierConnections, tenant: tenants, outlet: outlets, state: subscriptions.billingState })
      .from(supplierConnections)
      .innerJoin(supplierOrganizations, eq(supplierOrganizations.id, supplierConnections.organizationId))
      .innerJoin(tenants, eq(tenants.id, supplierConnections.tenantId))
      .innerJoin(outlets, eq(outlets.id, order.outletId))
      .leftJoin(subscriptions, eq(subscriptions.tenantId, tenants.id))
      .where(eq(supplierConnections.id, delivery.connectionId));
    const { company, connection, tenant, outlet } = parties;
    let seller: InvoiceParty = {
      name: company.legalName ?? company.name,
      address: company.address,
      gstin: company.gstin,
      stateCode: company.gstin?.slice(0, 2) ?? company.stateCode,
      email: company.email,
    };
    let buyer: InvoiceParty = {
      name: tenant.legalName ?? tenant.name,
      address: outlet.address ?? tenant.address,
      gstin: outlet.gstin,
      stateCode: outlet.gstin?.slice(0, 2) ?? parties.state,
      email: null,
    };
    // A credit note repeats the invoice it corrects: same parties, same GST.
    const invoice =
      kind === "credit_note"
        ? (
            await tx
              .select()
              .from(supplierBills)
              .where(and(eq(supplierBills.deliveryId, deliveryId), eq(supplierBills.kind, "invoice")))
              .orderBy(desc(supplierBills.createdAt))
              .limit(1)
          )[0]
        : null;
    if (invoice) ({ seller, buyer } = invoice);
    const lines = open.map(({ line, quantity, amount }, sortOrder) => {
      const before = invoice && billed.findLast((b) => b.deliveryLineId === line.id && b.kind === "invoice");
      return {
        deliveryLineId: line.id,
        name: line.name,
        hsnCode: before ? before.hsnCode : (deliveryLines.find((l) => l.line.id === line.id)?.hsnCode ?? null),
        unit: line.unit,
        quantity: quantity.toFixed(3),
        price: line.price,
        gstRate: before ? before.gstRate : seller.gstin ? (input.gstRates?.[line.id] ?? "0") : "0",
        amount: fromPaise(amount),
        sortOrder,
      };
    });
    const sameState = !seller.stateCode || !buyer.stateCode || seller.stateCode === buyer.stateCode;
    const sums = splitGst(lines.map((l) => ({ amount: toPaise(l.amount), gstRate: Number(l.gstRate) })), sameState);
    const issuedOn = today();
    const [bill] = await tx
      .insert(supplierBills)
      .values({
        organizationId: actor.organizationId,
        connectionId: connection.id,
        deliveryId,
        kind,
        invoiceId: invoice?.id,
        number: await nextSupplierNumber(tx, actor.organizationId, kind, kind === "invoice" ? company.invoicePrefix : "CN"),
        issuedOn,
        dueOn: kind === "invoice" ? addDays(issuedOn, connection.paymentDays) : null,
        taxable: fromPaise(sums.taxable),
        cgst: fromPaise(sums.cgst),
        sgst: fromPaise(sums.sgst),
        igst: fromPaise(sums.igst),
        total: fromPaise(sums.total),
        seller,
        buyer,
        note: input.note,
        createdBy: actor.userId,
        requestKey: input.requestKey,
      })
      .returning();
    await tx.insert(supplierBillLines).values(lines.map((l) => ({ ...l, billId: bill.id })));
    await mailRestaurant(
      tx,
      order,
      `${company.name}: ${kind === "invoice" ? "invoice" : "credit note"} ${bill.number}`,
      kind === "invoice"
        ? `Invoice ${bill.number} for ₹${bill.total}, to be paid by ${bill.dueOn}.`
        : `Credit note ${bill.number}: ₹${bill.total} is taken off what you owe.`,
    );
    return bill;
  });
}

const forSide = (side: { organizationId: string } | { tenantId: string }) =>
  "organizationId" in side ? eq(supplierConnections.organizationId, side.organizationId) : eq(supplierConnections.tenantId, side.tenantId);

export async function getBill(side: { organizationId: string } | { tenantId: string }, billId: string) {
  const [row] = await db
    .select({
      bill: supplierBills,
      delivery: { id: supplierDeliveries.id, number: supplierDeliveries.number },
      order: { id: purchaseOrders.id, number: purchaseOrders.number, outletId: purchaseOrders.outletId },
      paymentDetails: supplierOrganizations.paymentDetails,
    })
    .from(supplierBills)
    .innerJoin(supplierConnections, eq(supplierConnections.id, supplierBills.connectionId))
    .innerJoin(supplierOrganizations, eq(supplierOrganizations.id, supplierBills.organizationId))
    .innerJoin(supplierDeliveries, eq(supplierDeliveries.id, supplierBills.deliveryId))
    .innerJoin(purchaseOrders, eq(purchaseOrders.id, supplierDeliveries.purchaseOrderId))
    .where(and(eq(supplierBills.id, billId), forSide(side)));
  if (!row) return null;
  const [lines, corrects] = await Promise.all([
    db.select().from(supplierBillLines).where(eq(supplierBillLines.billId, billId)).orderBy(asc(supplierBillLines.sortOrder)),
    row.bill.invoiceId
      ? db.select({ number: supplierBills.number, issuedOn: supplierBills.issuedOn }).from(supplierBills).where(eq(supplierBills.id, row.bill.invoiceId))
      : [],
  ]);
  return { ...row, lines, corrects: corrects[0] ?? null };
}

export async function getBillsOfOrder(orderId: string) {
  const rows = await db
    .select({ bill: supplierBills })
    .from(supplierBills)
    .innerJoin(supplierDeliveries, eq(supplierDeliveries.id, supplierBills.deliveryId))
    .where(eq(supplierDeliveries.purchaseOrderId, orderId))
    .orderBy(asc(supplierBills.createdAt));
  return rows.map((r) => r.bill);
}

// ============ Payments ============

export type PaymentInput = {
  amount: number;
  method: (typeof SUPPLIER_PAYMENT_METHODS)[number];
  reference: string | null;
  paidOn: string;
  requestKey?: string;
};

async function insertPayment(
  tx: Tx,
  connectionId: string,
  userId: string,
  side: SupplierPayment["recordedBySide"],
  { amount, requestKey, ...input }: PaymentInput,
) {
  await lockRequest(tx, connectionId, requestKey);
  if (requestKey) {
    const [existing] = await tx
      .select()
      .from(supplierPayments)
      .where(and(eq(supplierPayments.connectionId, connectionId), eq(supplierPayments.requestKey, requestKey)));
    if (existing) return { payment: existing, isNew: false };
  }
  if (input.paidOn > today()) throw new AppError("The payment date is in the future");
  const mine = side === "supplier";
  const [payment] = await tx
    .insert(supplierPayments)
    .values({
      ...input,
      connectionId,
      requestKey,
      amount: amount.toFixed(2),
      recordedBySide: side,
      recordedBy: userId,
      status: mine ? "confirmed" : "waiting",
      ...(mine && { decidedBy: userId, decidedAt: new Date() }),
    })
    .returning();
  return { payment, isNew: true };
}

/** The supplier writes down money that came in. */
export async function recordPayment(actor: SupplierActor, connectionId: string, input: PaymentInput) {
  return db.transaction(async (tx) => {
    const connection = await ownConnection(tx, actor, connectionId);
    const { payment, isNew } = await insertPayment(tx, connectionId, actor.userId, "supplier", input);
    if (isNew) {
      await logAudit(tx, { tenantId: connection.tenantId, userId: null }, "supplier.payment", `${connection.supplier} wrote down a payment of ₹${payment.amount}`);
    }
    return payment;
  });
}

/** The restaurant says it paid. Counts once the supplier confirms it. */
export async function reportPayment(actor: Actor, connectionId: string, input: PaymentInput) {
  return db.transaction(async (tx) => {
    const [found] = await tx
      .select({ supplier: suppliers.name, company: supplierOrganizations, restaurant: tenants.name })
      .from(supplierConnections)
      .innerJoin(suppliers, eq(suppliers.id, supplierConnections.supplierId))
      .innerJoin(tenants, eq(tenants.id, supplierConnections.tenantId))
      .innerJoin(supplierOrganizations, eq(supplierOrganizations.id, supplierConnections.organizationId))
      .where(and(eq(supplierConnections.id, connectionId), eq(supplierConnections.tenantId, actor.tenantId)));
    if (!found) throw new AppError("This supplier was not found");
    const { payment, isNew } = await insertPayment(tx, connectionId, actor.userId, "restaurant", input);
    if (isNew) {
      await logAudit(tx, actor, "supplier.payment", `Wrote down a payment of ₹${payment.amount} to ${found.supplier}`);
      await queueEmail(tx, {
        to: found.company.email,
        subject: `${found.restaurant} says it paid ₹${payment.amount}`,
        body: `Please check that the money came, then confirm it here:\n${siteUrl(`/supplier/${found.company.id}/customers/${connectionId}`)}`,
      });
    }
    return payment;
  });
}

async function ownConnection(tx: Tx, actor: SupplierActor, connectionId: string) {
  const [row] = await tx
    .select({ tenantId: supplierConnections.tenantId, supplier: suppliers.name })
    .from(supplierConnections)
    .innerJoin(suppliers, eq(suppliers.id, supplierConnections.supplierId))
    .where(and(eq(supplierConnections.id, connectionId), eq(supplierConnections.organizationId, actor.organizationId)));
  if (!row) throw new AppError("This restaurant was not found");
  return row;
}

async function lockPayment(tx: Tx, actor: SupplierActor, paymentId: string) {
  const [payment] = await tx.select().from(supplierPayments).where(eq(supplierPayments.id, paymentId)).for("update");
  if (!payment) throw new AppError("This payment was not found");
  return { payment, connection: await ownConnection(tx, actor, payment.connectionId) };
}

/** Answers a payment the restaurant wrote down. A reason means the money did not come. */
export async function decidePayment(actor: SupplierActor, paymentId: string, refusal: string | null) {
  return db.transaction(async (tx) => {
    const { payment, connection } = await lockPayment(tx, actor, paymentId);
    if (payment.status !== "waiting") throw new AppError("This payment was already answered");
    await tx
      .update(supplierPayments)
      .set({ status: refusal ? "refused" : "confirmed", reason: refusal, decidedBy: actor.userId, decidedAt: new Date() })
      .where(eq(supplierPayments.id, paymentId));
    await logAudit(
      tx,
      { tenantId: connection.tenantId, userId: null },
      "supplier.payment",
      refusal
        ? `${connection.supplier} says the payment of ₹${payment.amount} did not come: ${refusal}`
        : `${connection.supplier} confirmed the payment of ₹${payment.amount}`,
    );
  });
}

export async function reversePayment(actor: SupplierActor, paymentId: string, reason: string) {
  return db.transaction(async (tx) => {
    const { payment, connection } = await lockPayment(tx, actor, paymentId);
    if (payment.status !== "confirmed" || payment.reversedAt) throw new AppError("This payment does not count any more");
    await tx
      .update(supplierPayments)
      .set({ reversedAt: new Date(), reversedBy: actor.userId, reason })
      .where(eq(supplierPayments.id, paymentId));
    await logAudit(
      tx,
      { tenantId: connection.tenantId, userId: null },
      "supplier.payment",
      `${connection.supplier} took back the payment of ₹${payment.amount}: ${reason}`,
    );
  });
}

// ============ Statement ============

export type StatementRow = {
  key: string;
  at: Date;
  /** The date on the paper or payment. */
  day: string;
  text: string;
  billId?: string;
  paymentId?: string;
  /** Paise. Plus is owed, minus is paid or given back. */
  amount: number;
  balance: number;
};

/** Everything that changed the balance, oldest first. A reversed payment shows twice: in, and out again. */
export async function getStatement(connectionId: string) {
  const [bills, paid, [balance]] = await Promise.all([
    db.select().from(supplierBills).where(eq(supplierBills.connectionId, connectionId)),
    db.select().from(supplierPayments).where(eq(supplierPayments.connectionId, connectionId)).orderBy(desc(supplierPayments.createdAt)),
    getBalances(db, [connectionId]),
  ]);
  const rows: Omit<StatementRow, "balance">[] = bills.map((b) => ({
    key: b.id,
    at: b.createdAt,
    day: b.issuedOn,
    text: `${b.kind === "invoice" ? "Invoice" : "Credit note"} ${b.number}`,
    billId: b.id,
    amount: (b.kind === "invoice" ? 1 : -1) * toPaise(b.total),
  }));
  for (const p of paid.filter((x) => x.status === "confirmed")) {
    const text = `Payment${p.reference ? ` ${p.reference}` : ""}`;
    rows.push({ key: p.id, at: p.decidedAt!, day: p.paidOn, text, amount: -toPaise(p.amount), ...(!p.reversedAt && { paymentId: p.id }) });
    if (p.reversedAt) {
      rows.push({
        key: `${p.id}-back`,
        at: p.reversedAt,
        day: businessDate(SUPPLIER_TIME_ZONE, p.reversedAt),
        text: `${text} taken back: ${p.reason}`,
        amount: toPaise(p.amount),
      });
    }
  }
  rows.sort((a, b) => a.at.getTime() - b.at.getTime());
  let running = 0;
  return {
    balance,
    rows: rows.map((row): StatementRow => ({ ...row, balance: (running += row.amount) })),
    waiting: paid.filter((p) => p.status === "waiting"),
    refused: paid.filter((p) => p.status === "refused").slice(0, 5),
  };
}

// ============ The supplier's customers ============

const customerRow = { connection: supplierConnections, restaurant: { name: tenants.name, phone: tenants.phone, address: tenants.address } };

export async function getCustomers(organizationId: string) {
  const rows = await db
    .select(customerRow)
    .from(supplierConnections)
    .innerJoin(tenants, eq(tenants.id, supplierConnections.tenantId))
    .where(eq(supplierConnections.organizationId, organizationId))
    .orderBy(asc(tenants.name));
  const balances = await getBalances(db, rows.map((r) => r.connection.id));
  return rows.map((row) => ({ ...row, balance: balances.find((b) => b.connectionId === row.connection.id)! }));
}

export async function getCustomer(organizationId: string, connectionId: string) {
  const [row] = await db
    .select(customerRow)
    .from(supplierConnections)
    .innerJoin(tenants, eq(tenants.id, supplierConnections.tenantId))
    .where(and(eq(supplierConnections.organizationId, organizationId), eq(supplierConnections.id, connectionId)));
  return row ?? null;
}
