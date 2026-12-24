import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getStockCounts } from "@/db/queries/stock-counts";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/tenant-context";

const COUNT_STATUS = {
  waiting: { label: "Waiting for approval", className: "bg-amber-100 text-amber-800" },
  approved: { label: "Approved", className: "bg-emerald-100 text-emerald-800" },
  rejected: { label: "Rejected", className: "bg-red-100 text-red-800" },
} as const;

export default async function StockCountsPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, role, outlet } = await requirePermission(tenantSlug, "viewStock");
  const counts = await getStockCounts(outlet.id);
  const base = `/${tenantSlug}/staff/counts`;
  const waiting = counts.some((c) => c.count.status === "waiting");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Stock count"
        description={outlet.name}
        actions={
          can(role, "manageStock") &&
          !waiting && (
            <Link href={`${base}/new`} className={buttonVariants("primary", "sm")}>
              Count stock
            </Link>
          )
        }
      />
      {waiting && (
        <p className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-800">
          A count is waiting for a manager. The next one can start after that.
        </p>
      )}
      {counts.length === 0 ? (
        <EmptyState title="No counts yet" description="Count the shelf and compare it with the books, at least once a week." />
      ) : (
        <DataTable
          rowKey={(c) => c.count.id}
          rows={counts}
          columns={[
            {
              header: "Counted",
              cell: (c) => (
                <Link href={`${base}/${c.count.id}`} className="font-medium text-accent hover:underline">
                  {formatDateTime(c.count.createdAt, tenant.timezone)}
                </Link>
              ),
            },
            { header: "By", cell: (c) => c.countedByName ?? "—" },
            { header: "Materials", cell: (c) => c.materials },
            { header: "Difference", cell: (c) => formatCurrency(c.differenceValue, tenant.currency) },
            {
              header: "",
              cell: (c) => <Badge className={COUNT_STATUS[c.count.status].className}>{COUNT_STATUS[c.count.status].label}</Badge>,
            },
          ]}
        />
      )}
    </div>
  );
}
