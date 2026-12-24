import Link from "next/link";
import { notFound } from "next/navigation";
import { closeTicketAction, replyTicketAction } from "@/app/admin/actions";
import { TicketStatus, TicketThread } from "@/components/ticket-thread";
import { ActionForm } from "@/components/ui/action-form";
import { buttonVariants } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { getTicket } from "@/db/queries/support";
import { requirePlatform } from "@/lib/platform-context";
import { isUuid } from "@/lib/utils";

export default async function TicketAdminPage({ params }: { params: Promise<{ ticketId: string }> }) {
  await requirePlatform("support");
  const { ticketId } = await params;
  const found = isUuid(ticketId) ? await getTicket(ticketId) : null;
  if (!found) notFound();
  const { ticket, tenant, messages } = found;
  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <PageHeader
        title={`#${ticket.number} ${ticket.subject}`}
        actions={
          <Link href={`/admin/restaurants/${tenant.id}`} className={buttonVariants("outline", "sm")}>
            {tenant.name}
          </Link>
        }
      />
      <div>
        <TicketStatus ticket={ticket} forPlatform />
      </div>
      <TicketThread messages={messages} usName="Our team" />
      <ActionForm action={replyTicketAction.bind(null, ticket.id)} submit="Send the answer">
        <FormField label="Your answer (also sent by mail)" htmlFor="body">
          <Textarea id="body" name="body" rows={5} required maxLength={5000} />
        </FormField>
      </ActionForm>
      {ticket.status !== "closed" && (
        <ActionForm action={closeTicketAction.bind(null, ticket.id)} submit="Close" variant="ghost" size="sm" />
      )}
    </div>
  );
}
