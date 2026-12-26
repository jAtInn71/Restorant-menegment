import Link from "next/link";
import { requirePermission } from "@/lib/tenant-context";
import { getOrderDishes, getOrdersForTenant } from "@/db/queries/orders";
import { PageHeader } from "@/components/ui/page-header";
import { DataTable } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { orderLabel, paymentStatusInfo, shortId } from "@/lib/order-label";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ORDER_STATUSES, isOrderStatus } from "@/lib/order-status";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";

const PAGE_SIZE = 50;

export default async function ManagerOrdersPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ status?: string; page?: string; q?: string }>;
}) {
  const { tenantSlug } = await params;
  const { status, page: pageParam, q: search } = await searchParams;
  const { tenant, outlet } = await requirePermission(tenantSlug, "adjust");

  const q = typeof search === "string" ? search.trim().slice(0, 60) : "";
  const validStatus = isOrderStatus(status) ? status : undefined;
  const page = /^[1-9]\d{0,5}$/.test(pageParam ?? "") ? Number(pageParam) : 1;
  // One extra row tells us whether there is a next page without a COUNT query.
  const rows = await getOrdersForTenant(tenant.id, {
    status: validStatus,
    q,
    outletId: outlet.id,
    limit: PAGE_SIZE + 1,
    offset: (page - 1) * PAGE_SIZE,
  });
  const orders = rows.slice(0, PAGE_SIZE);
  const dishes = await getOrderDishes(orders.map((o) => o.id));
  const hasNext = rows.length > PAGE_SIZE;
  const href = (to: { status?: string; page?: number }) => {
    const query = new URLSearchParams({ ...(to.status && { status: to.status }), ...(q && { q }), ...(to.page && { page: String(to.page) }) });
    return `/${tenantSlug}/manager/orders${query.size > 0 ? `?${query}` : ""}`;
  };
  const pageHref = (n: number) => href({ status: validStatus, page: n });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="All orders" description={outlet.name} />

      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#e8dccd]">
        <nav aria-label="Order status" className="-mb-px flex gap-1 overflow-x-auto">
          {[undefined, ...ORDER_STATUSES].map((s) => (
            <Link
              key={s ?? "all"}
              href={href({ status: s })}
              aria-current={validStatus === s ? "page" : undefined}
              className={cn(
                "rounded-t-[var(--radius-md)] border-b-2 px-4 py-2 text-sm font-semibold capitalize",
                validStatus === s ? "border-plum bg-plum/10 text-plum" : "border-transparent text-slate-700 hover:border-plum/40",
              )}
            >
              {s ?? "All"}
            </Link>
          ))}
        </nav>
        <form role="search" className="flex w-full gap-2 pb-2 sm:w-auto">
          {validStatus && <input type="hidden" name="status" value={validStatus} />}
          <Input type="search" name="q" defaultValue={q} key={q} maxLength={60} aria-label="Search these orders" placeholder="Order, table, guest or phone" className="h-9 rounded-full sm:w-64" />
          <Button variant="outline" size="sm" className="h-9 rounded-full">
            Search
          </Button>
        </form>
      </div>

      {orders.length === 0 ? (
        <EmptyState title={q ? `Nothing found for "${q}"` : "No orders"} description={q ? "Search by order number, table name, guest name or phone." : undefined} />
      ) : (
        <DataTable
          rowKey={(o) => o.id}
          rows={orders}
          columns={[
            { header: "Order", cell: (o) => (
                <Link href={`/${tenantSlug}/staff/orders/${o.id}`} className="font-semibold text-slate-900 hover:underline">
                  {shortId(o.id)}
                </Link>
              ),
            },
            { header: "Where", cell: (o) => <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium whitespace-nowrap">{orderLabel({ ...o, guestName: null })}</span> },
            { header: "Guest", cell: (o) => o.guestName ?? (o.customerId ? "Registered customer" : "—") },
            { header: "Dishes", cell: (o) => <span className="line-clamp-2 min-w-40">{dishes.get(o.id) ?? "—"}</span> },
            { header: "Placed", className: "whitespace-nowrap", cell: (o) => formatDateTime(o.createdAt, tenant.timezone) },
            { header: "Total", cell: (o) => <span className="font-semibold text-slate-900">{formatCurrency(o.total, tenant.currency)}</span> },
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
