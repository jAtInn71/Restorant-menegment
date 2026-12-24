import type { PurchaseOrder } from "@/db/queries/purchases";

type Status = PurchaseOrder["status"];
export const PURCHASE_STATUS: Record<Status, { label: string; className: string }> = {
  draft: { label: "Draft", className: "bg-slate-100 text-slate-700" },
  approved: { label: "Approved", className: "bg-sky-100 text-sky-800" },
  sent: { label: "Sent", className: "bg-indigo-100 text-indigo-800" },
  partly_received: { label: "Partly received", className: "bg-amber-100 text-amber-800" },
  received: { label: "Received", className: "bg-emerald-100 text-emerald-800" },
  cancelled: { label: "Cancelled", className: "bg-red-100 text-red-800" },
};
/** Goods can still arrive. */
export const canReceive = (status: Status) => ["approved", "sent", "partly_received"].includes(status);
