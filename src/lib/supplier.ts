import type { SupplierDelivery } from "@/db/queries/supplier-deliveries";
import type { PurchaseOrder } from "@/db/queries/purchases";

// Words and rules both sides of the supplier network share.

export const SUPPLIER_ROLES = ["owner", "staff"] as const;
export type SupplierRole = (typeof SUPPLIER_ROLES)[number];
export const SUPPLIER_ROLE_LABELS: Record<SupplierRole, string> = {
  owner: "Owner: everything",
  staff: "Staff: orders, deliveries and invoices",
};

export const SUPPLIER_PAYMENT_METHODS = ["bank", "upi", "cash", "cheque"] as const;
export const SUPPLIER_PAYMENT_LABELS: Record<(typeof SUPPLIER_PAYMENT_METHODS)[number], string> = {
  bank: "Bank transfer",
  upi: "UPI",
  cash: "Cash",
  cheque: "Cheque",
};

/** Suppliers work on Indian dates and financial years, whatever the server's clock says. */
export const SUPPLIER_TIME_ZONE = "Asia/Kolkata";

type Tone = { label: string; className: string };
export const DELIVERY_STATUS: Record<SupplierDelivery["status"], Tone> = {
  packed: { label: "Packed", className: "bg-sky-100 text-sky-800" },
  on_the_way: { label: "On the way", className: "bg-amber-100 text-amber-800" },
  received: { label: "Received", className: "bg-emerald-100 text-emerald-800" },
  cancelled: { label: "Cancelled", className: "bg-red-100 text-red-800" },
};

type OrderState = Pick<PurchaseOrder, "status" | "supplierStatus">;

/** What a connected order is waiting for, as each side should read it. Null for other orders. */
export function networkStatus(order: OrderState, side: "restaurant" | "supplier"): Tone | null {
  if (!order.supplierStatus) return null;
  const supplier = side === "supplier";
  if (order.supplierStatus === "rejected") return { label: supplier ? "You rejected it" : "Rejected by the supplier", className: "bg-red-100 text-red-800" };
  if (order.status === "cancelled") return { label: "Cancelled", className: "bg-red-100 text-red-800" };
  if (order.status === "received") return { label: "Received", className: "bg-emerald-100 text-emerald-800" };
  if (order.supplierStatus === "waiting") return { label: supplier ? "New" : "Waiting for the supplier", className: "bg-violet-100 text-violet-800" };
  if (order.supplierStatus === "changed") return { label: supplier ? "Waiting for the restaurant" : "Supplier wants a change", className: "bg-amber-100 text-amber-800" };
  if (order.status === "partly_received") return { label: "Partly received", className: "bg-amber-100 text-amber-800" };
  return { label: supplier ? "To deliver" : "Accepted by the supplier", className: "bg-sky-100 text-sky-800" };
}

/** A supplier may still change or refuse the order. The caller also checks that no goods are packed. */
export const canAnswer = (order: OrderState) => order.status === "sent" && order.supplierStatus !== "rejected";
/** Goods can be packed for it. */
export const canDeliver = (order: OrderState) =>
  order.supplierStatus === "accepted" && (order.status === "sent" || order.status === "partly_received");

export type TaxedLine = { amount: number; gstRate: number };
/** Splits prices that include GST. Whole paise; both halves are equal, as the law wants, and everything adds up. */
export function splitGst(lines: TaxedLine[], sameState: boolean) {
  const byRate = new Map<number, number>();
  for (const line of lines) byRate.set(line.gstRate, (byRate.get(line.gstRate) ?? 0) + line.amount);
  const result = { taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };
  for (const [gstRate, amount] of byRate) {
    const tax = amount - amount / (1 + gstRate);
    const half = sameState ? Math.round(tax / 2) : 0;
    const igst = sameState ? 0 : Math.round(tax);
    result.taxable += amount - 2 * half - igst;
    result.cgst += half;
    result.sgst += half;
    result.igst += igst;
    result.total += amount;
  }
  return result;
}
