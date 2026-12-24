import Link from "next/link";
import { openTicketAction } from "@/app/[tenantSlug]/owner/support/actions";
import { TicketStatus } from "@/components/ticket-thread";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { FormField } from "@/components/ui/form-field";
import { Input, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { getTickets } from "@/db/queries/support";
import { formatDateTime } from "@/lib/format";
import { requirePermission } from "@/lib/tenant-context";

export default async function SupportPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, account } = await requirePermission(tenantSlug, "administer");
  const tickets = await getTickets({ tenantId: tenant.id });
  const contact = [account.settings.supportPhone, account.settings.supportEmail].filter(Boolean).join(" · ");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Help" description={contact ? `Write to us here, or: ${contact}` : "Write to us. The answer appears here and comes by mail."} />
      {tickets.length > 0 && (
        <DataTable
          rowKey={(t) => t.ticket.id}
          rows={tickets}
          columns={[
            {
              header: "Question",
              cell: ({ ticket }) => (
                <Link href={`/${tenantSlug}/owner/support/${ticket.id}`} className="font-medium text-accent">
                  #{ticket.number} {ticket.subject}
                </Link>
              ),
            },
            { header: "Status", cell: ({ ticket }) => <TicketStatus ticket={ticket} /> },
            { header: "Last change", cell: ({ ticket }) => formatDateTime(ticket.updatedAt, tenant.timezone) },
          ]}
        />
      )}
      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>Ask a question</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm action={openTicketAction.bind(null, tenantSlug)} submit="Send">
            <FormField label="Title" htmlFor="subject">
              <Input id="subject" name="subject" required maxLength={120} />
            </FormField>
            <FormField label="How urgent is it?" htmlFor="priority">
              <Select id="priority" name="priority" defaultValue="normal">
                <option value="low">It can wait</option>
                <option value="normal">Normal</option>
                <option value="urgent">We cannot work</option>
              </Select>
            </FormField>
            <FormField label="What happened?" htmlFor="body">
              <Textarea id="body" name="body" rows={5} required maxLength={5000} />
            </FormField>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
