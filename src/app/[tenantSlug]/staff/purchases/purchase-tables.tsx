import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table";
import type { getPurchaseOrders, getReceipts } from "@/db/queries/purchases";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { PURCHASE_STATUS } from "@/lib/purchase-status";
import { networkStatus } from "@/lib/supplier";

type Shared = { base: string; currency: string; timeZone: string };

export function PurchaseOrderTable({
  rows,
  base,
  currency,
  timeZone,
}: Shared & { rows: Awaited<ReturnType<typeof getPurchaseOrders>> }) {
  if (rows.length === 0) return <p className="text-sm text-slate-500">None yet.</p>;
  return (
    <DataTable
      rowKey={(r) => r.order.id}
      rows={rows}
      columns={[
        {
          header: "Number",
          cell: (r) => (
            <Link href={`${base}/orders/${r.order.id}`} className="font-medium whitespace-nowrap text-accent hover:underline">
              {r.order.number}
            </Link>
          ),
        },
        { header: "Supplier", cell: (r) => r.supplier },
        { header: "Written", cell: (r) => formatDateTime(r.order.createdAt, timeZone) },
        { header: "Expected", cell: (r) => r.order.expectedOn ?? "—" },
        { header: "Total", cell: (r) => formatCurrency(r.order.total, currency) },
        {
          header: "Status",
          cell: ({ order }) => {
            const status = networkStatus(order, "restaurant") ?? PURCHASE_STATUS[order.status];
            return <Badge className={status.className}>{status.label}</Badge>;
          },
        },
      ]}
    />
  );
}

export function ReceiptTable({ rows, base, currency, timeZone }: Shared & { rows: Awaited<ReturnType<typeof getReceipts>> }) {
  if (rows.length === 0) return <p className="text-sm text-slate-500">None yet.</p>;
  return (
    <DataTable
      rowKey={(r) => r.receipt.id}
      rows={rows}
      columns={[
        {
          header: "Number",
          cell: (r) => (
            <Link href={`${base}/receipts/${r.receipt.id}`} className="font-medium whitespace-nowrap text-accent hover:underline">
              {r.receipt.number}
            </Link>
          ),
        },
        { header: "Supplier", cell: (r) => r.supplier ?? "Market or shop" },
        { header: "Received", cell: (r) => formatDateTime(r.receipt.receivedAt, timeZone) },
        { header: "By", cell: (r) => r.receivedByName ?? "—" },
        { header: "Total", cell: (r) => formatCurrency(r.receipt.total, currency) },
        { header: "", cell: (r) => r.receipt.reversedAt && <Badge className="bg-red-100 text-red-800">Undone</Badge> },
      ]}
    />
  );
}
