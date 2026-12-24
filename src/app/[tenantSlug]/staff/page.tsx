import Link from "next/link";
import { setTableStatus } from "@/app/[tenantSlug]/staff/actions";
import { AutoRefresh } from "@/components/auto-refresh";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { getOpenOrders } from "@/db/queries/orders";
import { getTables } from "@/db/queries/tables";
import { formatCurrency, timeElapsed } from "@/lib/format";
import { orderLabel, paymentStatusInfo, shortId } from "@/lib/order-label";
import { requirePermission } from "@/lib/tenant-context";
import { cn } from "@/lib/utils";

const TABLE_COLORS = {
  available: "border-emerald-300 bg-emerald-50",
  occupied: "border-red-300 bg-red-50",
  reserved: "border-amber-300 bg-amber-50",
  cleaning: "border-slate-300 bg-slate-100",
};

export default async function FloorPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, outlet } = await requirePermission(tenantSlug, "takeOrders");
  const [tables, open] = await Promise.all([getTables(tenant.id, outlet.id), getOpenOrders(outlet.id)]);
  const base = `/${tenantSlug}/staff`;
  const elsewhere = open.filter((o) => !tables.some((t) => t.id === o.order.tableId));

  const orderRow = ({ order, readyCount, hasBill }: (typeof open)[number], label?: string) => (
    <Link
      key={order.id}
      href={`${base}/orders/${order.id}`}
      className="flex flex-col gap-1 rounded-[var(--radius-md)] border border-slate-200 bg-white p-3 text-sm hover:border-accent"
    >
      <span className="flex items-center justify-between gap-2 font-medium text-slate-900">
        <span>{label ?? shortId(order.id)}</span>
        <span>{formatCurrency(order.total, tenant.currency)}</span>
      </span>
      <span className="flex flex-wrap items-center gap-1">
        <StatusBadge status={order.status} />
        {readyCount > 0 && <Badge className="bg-emerald-600 text-white">{readyCount} to serve</Badge>}
        {hasBill && (
          <Badge className={paymentStatusInfo(order.paymentStatus).color}>
            {order.paymentStatus === "pending" ? "Bill made" : paymentStatusInfo(order.paymentStatus).text}
          </Badge>
        )}
        {order.source === "online" && <Badge className="bg-violet-100 text-violet-800">Online</Badge>}
        <span className="text-xs text-slate-500">{timeElapsed(order.createdAt)}</span>
      </span>
    </Link>
  );

  return (
    <div className="flex flex-col gap-6">
      <AutoRefresh intervalMs={8000} />
      <PageHeader
        title="Tables & orders"
        description={outlet.name}
        actions={
          <Link href={`${base}/new`} className={buttonVariants("primary", "md")}>
            New takeaway
          </Link>
        }
      />

      {tables.length === 0 ? (
        <EmptyState title="No tables yet" description="The owner or a manager can add tables under Table setup." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {tables.map((table) => {
            const orders = open.filter((o) => o.order.tableId === table.id);
            // An open order always wins over a hand-set status.
            const status = orders.length > 0 ? "occupied" : table.status;
            return (
              <section
                key={table.id}
                aria-label={table.name}
                className={cn("flex flex-col gap-2 rounded-[var(--radius-lg)] border p-3", TABLE_COLORS[status])}
              >
                <div className="flex items-baseline justify-between">
                  <h2 className="font-semibold text-slate-900">{table.name}</h2>
                  <span className="text-xs capitalize text-slate-600">
                    {status} · seats {table.capacity}
                  </span>
                </div>
                {orders.map((o) => orderRow(o))}
                <div className="mt-auto flex flex-wrap items-center gap-2">
                  {!orders.some((o) => o.order.source === "staff") && (
                    <Link href={`${base}/new?table=${table.id}`} className={buttonVariants("primary", "sm")}>
                      Seat guests
                    </Link>
                  )}
                  {orders.length === 0 && status !== "available" && (
                    <ActionForm
                      action={setTableStatus.bind(null, tenantSlug, outlet.id, table.id, "available")}
                      submit={status === "cleaning" ? "Clean, make free" : "Make free"}
                      variant="outline"
                      size="sm"
                    />
                  )}
                  {status === "available" && (
                    <ActionForm
                      action={setTableStatus.bind(null, tenantSlug, outlet.id, table.id, "reserved")}
                      submit="Reserve"
                      variant="outline"
                      size="sm"
                    />
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-slate-900">Takeaway and other open orders</h2>
        {elsewhere.length === 0 ? (
          <p className="text-sm text-slate-500">None right now.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {elsewhere.map((o) => orderRow(o, orderLabel(o.order)))}
          </div>
        )}
      </section>
    </div>
  );
}
