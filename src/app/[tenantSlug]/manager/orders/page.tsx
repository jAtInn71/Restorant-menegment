import Link from "next/link";
import { requirePermission } from "@/lib/tenant-context";
import { getOrdersForTenant } from "@/db/queries/orders";
import { PageHeader } from "@/components/ui/page-header";
import { DataTable } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { orderLabel, paymentStatusInfo, shortId } from "@/lib/order-label";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ORDER_STATUSES, isOrderStatus } from "@/lib/order-status";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";

const PAGE_SIZE = 50;

export default async function ManagerOrdersPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ status?: string; page?: string }>;
}) {
  const { tenantSlug } = await params;
  const { status, page: pageParam } = await searchParams;
  const { tenant, outlet } = await requirePermission(tenantSlug, "adjust");

  const validStatus = isOrderStatus(status) ? status : undefined;
  const page = /^[1-9]\d{0,5}$/.test(pageParam ?? "") ? Number(pageParam) : 1;
  // One extra row tells us whether there is a next page without a COUNT query.
  const rows = await getOrdersForTenant(tenant.id, {
    status: validStatus,
    outletId: outlet.id,
    limit: PAGE_SIZE + 1,
    offset: (page - 1) * PAGE_SIZE,
  });
  const orders = rows.slice(0, PAGE_SIZE);
  const hasNext = rows.length > PAGE_SIZE;
  const pageHref = (n: number) =>
    `/${tenantSlug}/manager/orders?${new URLSearchParams({ ...(validStatus && { status: validStatus }), page: String(n) })}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="All orders" description={outlet.name} />

      <div className="flex flex-wrap gap-2">
        <Link
          href={`/${tenantSlug}/manager/orders`}
          className={cn(
            "rounded-full px-3 py-1.5 text-sm font-medium",
            !validStatus ? "bg-accent text-accent-foreground" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
          )}
        >
          All
        </Link>
        {ORDER_STATUSES.map((s) => (
          <Link
            key={s}
            href={`/${tenantSlug}/manager/orders?status=${s}`}
            className={cn(
              "rounded-full px-3 py-1.5 text-sm font-medium capitalize",
              validStatus === s ? "bg-accent text-accent-foreground" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
            )}
          >
            {s}
          </Link>
        ))}
      </div>

      {orders.length === 0 ? (
        <EmptyState title="No orders" />
      ) : (
        <DataTable
          rowKey={(o) => o.id}
          rows={orders}
          columns={[
            { header: "Order", cell: (o) => (
                <Link href={`/${tenantSlug}/staff/orders/${o.id}`} className="font-medium text-accent">
                  {shortId(o.id)}
                </Link>
              ),
            },
            { header: "Customer", cell: (o) => o.guestName ?? (o.customerId ? "Registered customer" : "—") },
            { header: "Where", cell: (o) => orderLabel({ ...o, guestName: null }) },
            { header: "Placed", cell: (o) => formatDateTime(o.createdAt, tenant.timezone) },
            { header: "Total", cell: (o) => formatCurrency(o.total, tenant.currency) },
            {
              header: "Status",
              cell: (o) => (
                <div className="flex flex-col items-start gap-1">
                  <StatusBadge status={o.status} />
                  <Badge className={paymentStatusInfo(o.paymentStatus).color}>
                    {paymentStatusInfo(o.paymentStatus).text}
                  </Badge>
                </div>
              ),
            },
          ]}
        />
      )}

      {(page > 1 || hasNext) && (
        <nav aria-label="Order pages" className="flex items-center justify-between text-sm text-slate-500">
          {page > 1 ? (
            <Link href={pageHref(page - 1)} className={buttonVariants("outline", "sm")}>
              Newer
            </Link>
          ) : (
            <span />
          )}
          <span>Page {page}</span>
          {hasNext ? (
            <Link href={pageHref(page + 1)} className={buttonVariants("outline", "sm")}>
              Older
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
