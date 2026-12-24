import { acknowledgeCancel, moveItems } from "@/app/[tenantSlug]/staff/actions";
import { AutoRefresh } from "@/components/auto-refresh";
import { ActionForm } from "@/components/ui/action-form";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getKitchenTickets } from "@/db/queries/kitchen";
import { timeElapsed } from "@/lib/format";
import { orderLabel } from "@/lib/order-label";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/tenant-context";
import { cn } from "@/lib/utils";

export default async function KitchenPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { role, outlet } = await requirePermission(tenantSlug, "viewKitchen");
  const tickets = await getKitchenTickets(outlet.id);
  const canCook = can(role, "cook");

  return (
    <div className="flex flex-col gap-6">
      <AutoRefresh intervalMs={5000} />
      <PageHeader title="Kitchen" description={`${outlet.name} · oldest first, updates by itself`} />
      {tickets.length === 0 ? (
        <EmptyState title="Nothing to cook" description="New orders appear here by themselves." />
      ) : (
        <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {tickets.map(({ ticket, items, ...order }) => {
            const cancelled = ticket.kind === "cancel";
            const move = (to: "preparing" | "ready", only: { itemId?: string; ticketId?: string }) =>
              moveItems.bind(null, tenantSlug, outlet.id, ticket.orderId, to, only);
            return (
              <section
                key={ticket.id}
                aria-label={`Ticket ${ticket.number}`}
                className={cn(
                  "flex flex-col gap-3 rounded-[var(--radius-lg)] border-2 bg-white p-4",
                  cancelled ? "border-red-500" : "border-slate-300",
                )}
              >
                <header className="flex items-baseline justify-between gap-2">
                  <h2 className="text-lg font-bold text-slate-900">
                    {ticket.number} · {orderLabel(order)}
                  </h2>
                  <span className="shrink-0 text-xs text-slate-500">{timeElapsed(ticket.createdAt)}</span>
                </header>
                {cancelled && <p className="font-bold text-red-700">STOP: do not make these</p>}
                <ul className="flex flex-col gap-2">
                  {items
                    .filter((i) => cancelled || i.status !== "voided")
                    .map((item) => (
                      <li key={item.id} className="flex items-center justify-between gap-2">
                        <div
                          className={cn(
                            (item.status === "ready" || item.status === "served") && "text-slate-400 line-through",
                          )}
                        >
                          <p className="text-base font-semibold">
                            {item.quantity} × {item.nameSnapshot}
                          </p>
                          {item.modifiers.length > 0 && (
                            <p className="text-sm">{item.modifiers.map((m) => m.name).join(", ")}</p>
                          )}
                          {item.note && <p className="text-sm font-semibold text-amber-700">{item.note}</p>}
                        </div>
                        {canCook && !cancelled && (item.status === "queued" || item.status === "preparing") && (
                          <ActionForm action={move("ready", { itemId: item.id })} submit="Ready" variant="outline" />
                        )}
                      </li>
                    ))}
                </ul>
                {canCook && (
                  <div className="flex flex-wrap gap-2">
                    {cancelled ? (
                      <ActionForm
                        action={acknowledgeCancel.bind(null, tenantSlug, outlet.id, ticket.id)}
                        submit="Seen"
                        variant="destructive"
                      />
                    ) : (
                      <>
                        {items.some((i) => i.status === "queued") && (
                          <ActionForm
                            action={move("preparing", { ticketId: ticket.id })}
                            submit="Start cooking"
                            variant="secondary"
                          />
                        )}
                        <ActionForm action={move("ready", { ticketId: ticket.id })} submit="All ready" />
                      </>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
