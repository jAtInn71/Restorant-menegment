import { notFound } from "next/navigation";
import { decideCountAction } from "@/app/[tenantSlug]/staff/stock-actions";
import { ActionForm } from "@/components/ui/action-form";
import { DataTable } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { getStockCount } from "@/db/queries/stock-counts";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { formatQuantity, to4 } from "@/lib/stock";
import { requirePermission } from "@/lib/tenant-context";
import { cn, isUuid } from "@/lib/utils";

export default async function StockCountPage({ params }: { params: Promise<{ tenantSlug: string; countId: string }> }) {
  const { tenantSlug, countId } = await params;
  const { tenant, role, outlet } = await requirePermission(tenantSlug, "viewStock");
  const found = isUuid(countId) ? await getStockCount(outlet.id, countId) : null;
  if (!found) notFound();
  const { count, lines } = found;
  const rows = lines.map((l) => {
    const difference = (to4(l.line.counted) - to4(l.line.expected)) / 10_000;
    return { ...l, difference, value: difference * Number(l.line.unitCost) };
  });
  const waiting = count.status === "waiting";
  const suspicious = waiting ? rows.filter((r) => r.changedSince) : [];
  const total = rows.reduce((sum, r) => sum + r.value, 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Stock count"
        description={`${outlet.name} · ${formatDateTime(count.createdAt, tenant.timezone)}${found.countedByName ? ` · ${found.countedByName}` : ""}`}
      />
      <p className="text-sm text-slate-700">
        {waiting
          ? "Compare the count with the books. Stock changes only when it is approved."
          : `${count.status === "approved" ? "Approved" : "Rejected; stock did not change"}${found.decidedByName ? ` by ${found.decidedByName}` : ""}.`}
        {count.note && ` Note: ${count.note}`}
      </p>
      {suspicious.length > 0 && (
        <p className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-800">
          Goods or waste were written down after this count for {suspicious.map((r) => r.name).join(", ")}. If they were already on the
          shelf (or gone) when it was counted, reject this count and count again, or they will be counted twice.
        </p>
      )}
      <DataTable
        rowKey={(r) => r.line.materialId}
        rows={rows}
        columns={[
          { header: "Material", cell: (r) => r.name },
          { header: "In the books", cell: (r) => formatQuantity(r.line.expected, r.unit) },
          { header: "Counted", cell: (r) => formatQuantity(r.line.counted, r.unit) },
          {
            header: "Difference",
            cell: (r) => (
              <span className={cn(r.difference < 0 ? "font-semibold text-red-700" : r.difference > 0 ? "text-amber-700" : "text-emerald-700")}>
                {r.difference === 0 ? "Matches" : `${r.difference > 0 ? "+" : ""}${formatQuantity(r.difference, r.unit)}`}
              </span>
            ),
          },
          { header: "Worth", cell: (r) => (r.difference === 0 ? "" : formatCurrency(r.value, tenant.currency)) },
        ]}
      />
      <p className="text-right text-base font-semibold text-slate-900">
        {total === 0
          ? "No difference in value"
          : `${total < 0 ? "Missing" : "Extra"}: ${formatCurrency(Math.abs(total), tenant.currency)}`}
      </p>
      {waiting &&
        (can(role, "approveStock") ? (
          <div className="flex flex-wrap gap-3">
            <ActionForm
              action={decideCountAction.bind(null, tenantSlug, outlet.id, count.id, true)}
              submit="Approve and correct stock"
            />
            <ActionForm
              action={decideCountAction.bind(null, tenantSlug, outlet.id, count.id, false)}
              submit="Reject"
              variant="outline"
              confirm="Reject this count? Stock stays as it is."
            />
          </div>
        ) : (
          <p className="text-sm text-slate-500">A manager or owner has to approve this count.</p>
        ))}
    </div>
  );
}
