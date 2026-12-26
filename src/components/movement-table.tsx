import { DataTable } from "@/components/ui/data-table";
import type { getMovements } from "@/db/queries/stock";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { formatQuantity, REASON_LABELS } from "@/lib/stock";

type Row = Awaited<ReturnType<typeof getMovements>>[number];
const KINDS: Record<Row["movement"]["kind"], string> = {
  opening: "Opening stock",
  purchase: "Goods received",
  purchase_reversal: "Receipt undone",
  sale: "Used by an order",
  waste: "Waste",
  count: "Stock count",
  cost: "Cost corrected",
  transfer_out: "Sent to another outlet",
  transfer_in: "Received from another outlet",
  used: "Used in a batch",
  made: "Made in the kitchen",
};

export function MovementTable({ rows, currency, timeZone }: { rows: Row[]; currency: string; timeZone: string }) {
  return (
    <DataTable
      rowKey={(r) => r.movement.id}
      rows={rows}
      columns={[
        { header: "When", cell: (r) => formatDateTime(r.movement.createdAt, timeZone) },
        {
          header: "What",
          cell: ({ movement: m }) =>
            m.kind === "sale" && Number(m.quantity) > 0
              ? "Order cancelled, moved to waste"
              : `${KINDS[m.kind]}${m.reason ? `: ${REASON_LABELS[m.reason]}` : ""}`,
        },
        {
          header: "Quantity",
          cell: ({ movement: m, unit }) =>
            Number(m.quantity) === 0 ? "—" : `${Number(m.quantity) > 0 ? "+" : ""}${formatQuantity(m.quantity, unit)}`,
        },
        { header: "Value", cell: (r) => formatCurrency(r.movement.value, currency) },
        { header: "By", cell: (r) => r.userName ?? "—" },
        { header: "Note", cell: (r) => r.movement.note ?? "" },
      ]}
    />
  );
}
