import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table";
import type { getSupplierOrders } from "@/db/queries/supplier-orders";
import { formatPlainDay } from "@/components/supplier-papers";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { networkStatus } from "@/lib/supplier";

export function OrderTable({ rows, base }: { rows: Awaited<ReturnType<typeof getSupplierOrders>>; base: string }) {
  if (rows.length === 0) return <p className="text-sm text-slate-500">None.</p>;
  return (
    <DataTable
      rowKey={(r) => r.order.id}
      rows={rows}
      columns={[
        {
          header: "Order",
          cell: (r) => (
            <Link href={`${base}/orders/${r.order.id}`} className="font-medium whitespace-nowrap text-accent hover:underline">
              {r.order.number}
            </Link>
          ),
        },
        { header: "Restaurant", cell: (r) => `${r.restaurant}, ${r.outlet.name}` },
        { header: "Came", cell: (r) => formatDateTime(r.order.sentAt!) },
        {
          header: "Deliver on",
          cell: ({ order }) => (order.promisedOn ?? order.expectedOn ? formatPlainDay((order.promisedOn ?? order.expectedOn)!) : "—"),
        },
        { header: "Total", cell: (r) => formatCurrency(r.order.total) },
        {
          header: "Status",
          cell: ({ order }) => {
            const status = networkStatus(order, "supplier")!;
            return <Badge className={status.className}>{status.label}</Badge>;
          },
        },
      ]}
    />
  );
}
