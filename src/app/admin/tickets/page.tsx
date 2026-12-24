import Link from "next/link";
import { TicketStatus } from "@/components/ticket-thread";
import { buttonVariants } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getTickets } from "@/db/queries/support";
import { formatDateTime } from "@/lib/format";
import { requirePlatform } from "@/lib/platform-context";

const PRIORITY = { low: "Can wait", normal: "Normal", urgent: "Cannot work" };

export default async function TicketsAdminPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  await requirePlatform("support");
  const showAll = (await searchParams).all === "1";
  const tickets = await getTickets({ onlyOpen: !showAll });
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Questions"
        actions={
          <Link href={showAll ? "/admin/tickets" : "/admin/tickets?all=1"} className={buttonVariants("outline", "sm")}>
            {showAll ? "Only open ones" : "Also closed ones"}
          </Link>
        }
      />
      {tickets.length === 0 ? (
        <EmptyState title="No open questions" />
      ) : (
        <DataTable
          rowKey={(t) => t.ticket.id}
          rows={tickets}
          columns={[
            {
              header: "Question",
              cell: ({ ticket }) => (
                <Link href={`/admin/tickets/${ticket.id}`} className="font-medium text-accent">
                  #{ticket.number} {ticket.subject}
                </Link>
              ),
            },
            { header: "Restaurant", cell: (t) => t.tenantName },
            { header: "Urgency", cell: ({ ticket }) => PRIORITY[ticket.priority] },
            { header: "Status", cell: ({ ticket }) => <TicketStatus ticket={ticket} forPlatform /> },
            { header: "Last change", cell: ({ ticket }) => formatDateTime(ticket.updatedAt) },
          ]}
        />
      )}
    </div>
  );
}
