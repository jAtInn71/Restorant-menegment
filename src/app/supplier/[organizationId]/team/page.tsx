import { cancelColleagueInviteAction, inviteColleagueAction, removeColleagueAction } from "@/app/supplier/[organizationId]/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { LinkForm } from "@/components/ui/link-form";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { getSupplierTeam } from "@/db/queries/supplier-organizations";
import { formatDate } from "@/lib/format";
import { SUPPLIER_ROLE_LABELS, SUPPLIER_ROLES } from "@/lib/supplier";
import { requireSupplierAccess } from "@/lib/supplier-context";

export default async function SupplierTeamPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organization, userId } = await requireSupplierAccess((await params).organizationId, "owner");
  const { members, invited } = await getSupplierTeam(organization.id);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Team" />
      <DataTable
        rowKey={(m) => m.id}
        rows={members}
        columns={[
          { header: "Name", cell: (m) => m.name ?? "—" },
          { header: "Email", cell: (m) => m.email },
          { header: "May do", cell: (m) => SUPPLIER_ROLE_LABELS[m.role] },
          {
            header: "",
            cell: (m) =>
              m.id !== userId && (
                <ActionForm
                  action={removeColleagueAction.bind(null, organization.id, m.id)}
                  submit="Remove"
                  variant="outline"
                  size="sm"
                  confirm={`Remove ${m.name ?? m.email} from the team?`}
                />
              ),
          },
        ]}
      />
      {invited.length > 0 && (
        <DataTable
          rowKey={(i) => i.id}
          rows={invited}
          columns={[
            { header: "Invited", cell: (i) => i.email },
            { header: "May do", cell: (i) => SUPPLIER_ROLE_LABELS[i.role] },
            { header: "Link works until", cell: (i) => formatDate(i.expiresAt) },
            {
              header: "",
              cell: (i) => <ActionForm action={cancelColleagueInviteAction.bind(null, organization.id, i.id)} submit="Cancel" variant="outline" size="sm" />,
            },
          ]}
        />
      )}
      <Card className="max-w-md">
        <CardHeader>
          <CardTitle>Invite someone</CardTitle>
        </CardHeader>
        <CardContent>
          <LinkForm
            action={inviteColleagueAction.bind(null, organization.id)}
            submit="Send invitation"
            hint="We mailed this link. You can also send it yourself. It works once, for 7 days, and is shown only now."
          >
            <FormField label="Email" htmlFor="invite-email">
              <Input id="invite-email" name="email" type="email" required />
            </FormField>
            <FormField label="May do" htmlFor="invite-role">
              <Select id="invite-role" name="role" defaultValue="staff">
                {SUPPLIER_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {SUPPLIER_ROLE_LABELS[role]}
                  </option>
                ))}
              </Select>
            </FormField>
          </LinkForm>
        </CardContent>
      </Card>
    </div>
  );
}
