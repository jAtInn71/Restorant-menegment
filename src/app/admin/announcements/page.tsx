import { announceAction, endAnnouncementAction } from "@/app/admin/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { getOpenAnnouncements } from "@/db/queries/admin";
import { formatDateTime } from "@/lib/format";
import { requirePlatform } from "@/lib/platform-context";

export default async function AnnouncementsPage() {
  await requirePlatform("manage");
  const rows = await getOpenAnnouncements();
  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <PageHeader title="Announcements" description="Shown above every staff screen of every restaurant, for example before planned work on the server." />
      {rows.length === 0 && <EmptyState title="Nothing is announced now" />}
      {rows.map((row) => (
        <Card key={row.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <div>
            <p>{row.message}</p>
            <p className="text-xs text-slate-500">until {formatDateTime(row.endsAt)}</p>
          </div>
          <ActionForm action={endAnnouncementAction.bind(null, row.id)} submit="Take down" size="sm" variant="outline" />
        </Card>
      ))}
      <ActionForm action={announceAction} submit="Show to everyone" confirm="Show this to every restaurant now?">
        <FormField label="Message" htmlFor="message">
          <Input id="message" name="message" required maxLength={300} />
        </FormField>
        <FormField label="For how many days?" htmlFor="days">
          <Input id="days" name="days" inputMode="numeric" defaultValue="3" required className="w-24" />
        </FormField>
      </ActionForm>
    </div>
  );
}
