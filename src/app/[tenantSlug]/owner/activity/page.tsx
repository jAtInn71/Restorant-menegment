import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getAuditLogs } from "@/db/queries/audit";
import { formatDateTime } from "@/lib/format";
import { requirePermission } from "@/lib/tenant-context";

const PAGE_SIZE = 50;

export default async function ActivityPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ before?: string }>;
}) {
  const { tenantSlug } = await params;
  const { before } = await searchParams;
  const { tenant } = await requirePermission(tenantSlug, "administer");
  const cursor = before ? new Date(before) : undefined;
  const logs = await getAuditLogs(tenant.id, {
    limit: PAGE_SIZE,
    before: cursor && !Number.isNaN(cursor.getTime()) ? cursor : undefined,
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Activity"
        description="Who made bills, gave discounts, removed items, refunded money, closed shifts or changed settings. It cannot be edited."
      />
      {logs.length === 0 ? (
        <EmptyState title="Nothing here yet" />
      ) : (
        <DataTable
          rowKey={(l) => l.log.id}
          rows={logs}
          columns={[
            { header: "When", className: "whitespace-nowrap", cell: (l) => formatDateTime(l.log.createdAt, tenant.timezone) },
            { header: "Who", cell: (l) => l.userName ?? l.userEmail ?? "Deleted account" },
            { header: "Outlet", cell: (l) => l.outletName ?? "—" },
            {
              header: "What",
              cell: (l) =>
                l.log.orderId ? (
                  <Link href={`/${tenantSlug}/staff/orders/${l.log.orderId}`} className="text-accent">
                    {l.log.summary}
                  </Link>
                ) : (
                  l.log.summary
                ),
            },
          ]}
        />
      )}
      {logs.length === PAGE_SIZE && (
        <Link
          href={`/${tenantSlug}/owner/activity?before=${encodeURIComponent(logs[PAGE_SIZE - 1].log.createdAt.toISOString())}`}
          className={buttonVariants("outline", "sm", "self-start")}
        >
          Older
        </Link>
      )}
    </div>
  );
}
