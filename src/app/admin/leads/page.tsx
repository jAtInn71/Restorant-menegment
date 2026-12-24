import { updateLeadAction } from "@/app/admin/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { getLeads } from "@/db/queries/admin";
import { formatDateTime } from "@/lib/format";
import { requirePlatform } from "@/lib/platform-context";

export default async function LeadsPage() {
  await requirePlatform("sell");
  const leads = await getLeads();
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <PageHeader title="Demo requests" description="From the form on the website. New ones first." />
      {leads.length === 0 && <EmptyState title="No requests yet" />}
      {leads.map((lead) => (
        <Card key={lead.id} className="flex flex-col gap-3 p-4 text-sm">
          <div className="break-words">
            <p className="font-semibold">
              {lead.restaurant}
              {lead.city && `, ${lead.city}`}
            </p>
            <p>
              {lead.name}, <a href={`tel:${lead.phone}`} className="text-accent">{lead.phone}</a>
              {lead.email && `, ${lead.email}`}
            </p>
            {lead.message && <p className="mt-1 whitespace-pre-wrap text-slate-600">{lead.message}</p>}
            <p className="mt-1 text-xs text-slate-500">{formatDateTime(lead.createdAt)}</p>
          </div>
          <ActionForm action={updateLeadAction.bind(null, lead.id)} submit="Save" size="sm" variant="outline" successMessage="Saved">
            <div className="flex flex-wrap gap-2">
              <Select name="status" defaultValue={lead.status} aria-label="Status" className="w-36">
                <option value="new">New</option>
                <option value="contacted">Called</option>
                <option value="won">Customer</option>
                <option value="lost">Not interested</option>
              </Select>
              <Input name="note" defaultValue={lead.note ?? ""} placeholder="Note" aria-label="Note" className="min-w-52 flex-1" />
            </div>
          </ActionForm>
        </Card>
      ))}
    </div>
  );
}
