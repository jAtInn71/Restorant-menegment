import Link from "next/link";
import { assignDriverAction, moveDelivery } from "@/app/[tenantSlug]/staff/actions";
import { AutoRefresh } from "@/components/auto-refresh";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { getDeliveries, getDrivers } from "@/db/queries/deliveries";
import { formatCurrency, timeElapsed } from "@/lib/format";
import { shortId } from "@/lib/order-label";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/tenant-context";

export default async function DeliveriesPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, role, userId, outlet } = await requirePermission(tenantSlug, "deliver");
  const sendsOut = can(role, "dispatch");
  const [deliveries, drivers] = await Promise.all([
    getDeliveries(outlet.id, sendsOut ? undefined : userId),
    sendsOut ? getDrivers(tenant.id, outlet.id) : [],
  ]);

  return (
    <div className="flex flex-col gap-6">
      <AutoRefresh />
      <PageHeader title={sendsOut ? "Deliveries" : "Your deliveries"} description={outlet.name} />
      {deliveries.length === 0 ? (
        <EmptyState title="Nothing to deliver" description="New deliveries appear here by themselves." />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {deliveries.map(({ order, driverName, due, items }) => {
            const step = order.deliveredAt ? "delivered" : order.dispatchedAt ? "on_way" : order.status === "ready" ? "ready" : "cooking";
            const badge = {
              cooking: { text: "In the kitchen", color: "bg-amber-100 text-amber-800" },
              ready: { text: "Ready to go", color: "bg-emerald-600 text-white" },
              on_way: { text: "On the way", color: "bg-blue-100 text-blue-800" },
              delivered: { text: "Delivered", color: "bg-emerald-100 text-emerald-800" },
            }[step];
            const place = [order.deliveryAddress, order.deliveryArea].filter(Boolean).join(", ");
            return (
              <section
                key={order.id}
                aria-label={`Delivery ${shortId(order.id)}`}
                className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-slate-200 bg-white p-4 text-sm"
              >
                <header className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-slate-900">
                    {sendsOut && can(role, "takeOrders") ? (
                      <Link href={`/${tenantSlug}/staff/orders/${order.id}`} className="hover:text-accent">
                        {shortId(order.id)} · {order.guestName}
                      </Link>
                    ) : (
                      `${shortId(order.id)} · ${order.guestName}`
                    )}
                  </h2>
                  <span className="flex items-center gap-2">
                    <Badge className={badge.color}>{badge.text}</Badge>
                    <span className="text-xs text-slate-500">{timeElapsed(order.createdAt)}</span>
                  </span>
                </header>
                <p>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent underline"
                  >
                    {place}
                  </a>
                  <br />
                  <a href={`tel:+91${order.guestPhone}`} className="text-accent underline">
                    {order.guestPhone}
                  </a>
                </p>
                <p className="text-slate-600">{items.map((i) => `${i.quantity} × ${i.nameSnapshot}`).join(", ")}</p>
                <p className={Number(due) > 0 ? "font-semibold text-amber-800" : "text-emerald-700"}>
                  {Number(due) > 0
                    ? step === "delivered"
                      ? sendsOut
                        ? `Take ${formatCurrency(due, tenant.currency)} from the driver and enter the payment on the order`
                        : `Hand ${formatCurrency(due, tenant.currency)} to the cashier`
                      : `Collect ${formatCurrency(due, tenant.currency)}`
                    : "Paid. Nothing to collect"}
                </p>
                {sendsOut && step !== "delivered" && (
                  <ActionForm
                    key={order.driverId ?? "none"}
                    action={assignDriverAction.bind(null, tenantSlug, outlet.id, order.id)}
                    submit="Save driver"
                    variant="outline"
                    size="sm"
                    className="sm:flex-row sm:items-center"
                  >
                    <Select name="driverId" defaultValue={order.driverId ?? ""} aria-label="Driver" className="sm:w-56">
                      <option value="">No driver yet</option>
                      {drivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </Select>
                  </ActionForm>
                )}
                {step === "delivered" && driverName && <p className="text-slate-500">Delivered by {driverName}</p>}
                {step === "ready" && (
                  <ActionForm action={moveDelivery.bind(null, tenantSlug, outlet.id, order.id, "dispatched")} submit="Leaving now" />
                )}
                {step === "on_way" && (
                  <ActionForm
                    action={moveDelivery.bind(null, tenantSlug, outlet.id, order.id, "delivered")}
                    submit="Delivered"
                    confirm={Number(due) > 0 ? `Did you collect ${formatCurrency(due, tenant.currency)}?` : undefined}
                  />
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
