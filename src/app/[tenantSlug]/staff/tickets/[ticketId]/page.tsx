import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { PrintButton } from "@/components/ui/print-button";
import { getKitchenTicket } from "@/db/queries/kitchen";
import { formatDateTime } from "@/lib/format";
import { orderLabel } from "@/lib/order-label";
import { requirePermission } from "@/lib/tenant-context";

export default async function PrintTicketPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; ticketId: string }>;
}) {
  const { tenantSlug, ticketId } = await params;
  const { tenant, outlets } = await requirePermission(tenantSlug, null);
  const found = await getKitchenTicket(tenant.id, outlets.map((o) => o.id), ticketId);
  if (!found) notFound();
  const { ticket, items } = found;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2 print:hidden">
        <PrintButton />
        <Link href={`/${tenantSlug}/staff/orders/${ticket.orderId}`} className={buttonVariants("outline", "md")}>
          Back to order
        </Link>
      </div>
      <article className="mx-auto w-full max-w-[72mm] bg-white p-3 text-sm text-black print:p-0">
        <h1 className="text-center text-lg font-bold">
          {ticket.kind === "cancel" ? "CANCEL " : ""}KOT {ticket.number}
        </h1>
        <p className="text-center text-base font-semibold">{orderLabel(found)}</p>
        <p className="text-center text-xs">{formatDateTime(ticket.createdAt, tenant.timezone)}</p>
        <ul className="mt-2 border-t border-dashed border-black pt-2">
          {items.map((item) => (
            <li key={item.id} className="py-1">
              <p className="font-semibold">
                {item.quantity} × {item.nameSnapshot}
              </p>
              {item.modifiers.length > 0 && <p className="pl-4 text-xs">+ {item.modifiers.map((m) => m.name).join(", ")}</p>}
              {item.note && <p className="pl-4 text-xs font-bold">Note: {item.note}</p>}
              {ticket.kind === "cancel" && item.voidReason && <p className="pl-4 text-xs">{item.voidReason}</p>}
            </li>
          ))}
        </ul>
      </article>
    </div>
  );
}
