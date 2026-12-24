import Link from "next/link";
import { notFound } from "next/navigation";
import { closeTicketAction, replyAction } from "@/app/[tenantSlug]/owner/support/actions";
import { TicketStatus, TicketThread } from "@/components/ticket-thread";
import { ActionForm } from "@/components/ui/action-form";
import { buttonVariants } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { getTicket } from "@/db/queries/support";
import { requirePermission } from "@/lib/tenant-context";
import { isUuid } from "@/lib/utils";

export default async function TicketPage({ params }: { params: Promise<{ tenantSlug: string; ticketId: string }> }) {
  const { tenantSlug, ticketId } = await params;
  const { tenant, account } = await requirePermission(tenantSlug, "administer");
  const found = isUuid(ticketId) ? await getTicket(ticketId, tenant.id) : null;
  if (!found) notFound();
  const { ticket, messages } = found;
  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <PageHeader
        title={`#${ticket.number} ${ticket.subject}`}
        actions={
          <Link href={`/${tenantSlug}/owner/support`} className={buttonVariants("outline", "sm")}>
            All questions
          </Link>
        }
      />
      <div>
        <TicketStatus ticket={ticket} />
      </div>
      <TicketThread messages={messages} usName={account.settings.productName} />
      <ActionForm action={replyAction.bind(null, tenantSlug, ticket.id)} submit="Send">
        <FormField label={ticket.status === "closed" ? "Write again to open it" : "Your answer"} htmlFor="body">
          <Textarea id="body" name="body" rows={4} required maxLength={5000} />
        </FormField>
      </ActionForm>
      {ticket.status !== "closed" && (
        <ActionForm action={closeTicketAction.bind(null, tenantSlug, ticket.id)} submit="It is solved" variant="ghost" size="sm" />
      )}
    </div>
  );
}
