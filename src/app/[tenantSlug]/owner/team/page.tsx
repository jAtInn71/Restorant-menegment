import { AccessFields } from "@/app/[tenantSlug]/owner/team/access-fields";
import { cancelInvite, changeAccess, removeMember } from "@/app/[tenantSlug]/owner/team/actions";
import { InviteForm } from "@/app/[tenantSlug]/owner/team/invite-form";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DetailsPanel } from "@/components/ui/details-panel";
import { PageHeader } from "@/components/ui/page-header";
import { getOpenInvitations } from "@/db/queries/invitations";
import { getMembersForTenant } from "@/db/queries/memberships";
import { getOutlets } from "@/db/queries/outlets";
import { formatDateTime } from "@/lib/format";
import { isStaffRole, reachesAllOutlets, ROLE_LABELS } from "@/lib/permissions";
import { requirePermission } from "@/lib/tenant-context";

export default async function TeamPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, userId } = await requirePermission(tenantSlug, "administer");
  const [members, invitations, allOutlets] = await Promise.all([
    getMembersForTenant(tenant.id),
    getOpenInvitations(tenant.id),
    getOutlets(tenant.id),
  ]);
  const outlets = allOutlets.map(({ id, name }) => ({ id, name }));
  const outletName = new Map(outlets.map((o) => [o.id, o.name]));
  const now = new Date();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Team" description="Who works here, what they may do, and at which outlets." />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex flex-col gap-3">
          {members.map(({ membership: { role }, user, outletIds }) => (
            <Card key={user.id}>
              <CardContent className="flex flex-col gap-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900">{user.name ?? user.email}</p>
                    <p className="truncate text-sm text-slate-500">{user.email}</p>
                    {isStaffRole(role) && (
                      <p className="text-xs text-slate-500">
                        {reachesAllOutlets(role)
                          ? "All outlets"
                          : outletIds.map((id) => outletName.get(id)).join(", ") || "No outlet yet"}
                      </p>
                    )}
                  </div>
                  <Badge className="bg-slate-100 text-slate-700">{ROLE_LABELS[role]}</Badge>
                </div>
                {user.id !== userId && (
                  <DetailsPanel label="Change or remove">
                    <div className="flex flex-col gap-3">
                      <ActionForm action={changeAccess.bind(null, tenantSlug, user.id)} submit="Save" size="sm" successMessage="Saved">
                        <AccessFields
                          idPrefix={user.id}
                          outlets={outlets}
                          role={isStaffRole(role) ? role : undefined}
                          outletIds={outletIds}
                        />
                      </ActionForm>
                      <ActionForm
                        action={removeMember.bind(null, tenantSlug, user.id)}
                        submit="Remove from team"
                        variant="destructive"
                        size="sm"
                        confirm={`Remove ${user.email} from the team? They lose access at once.`}
                      />
                    </div>
                  </DetailsPanel>
                )}
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Invite someone</CardTitle>
            </CardHeader>
            <CardContent>
              <InviteForm tenantSlug={tenantSlug} outlets={outlets} />
            </CardContent>
          </Card>
          {invitations.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Not joined yet</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                {invitations.map((i) => (
                  <div key={i.id} className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate">{i.email}</p>
                      <p className="text-xs text-slate-500">
                        {ROLE_LABELS[i.role]} ·{" "}
                        {i.expiresAt > now ? `until ${formatDateTime(i.expiresAt, tenant.timezone)}` : "expired"}
                      </p>
                    </div>
                    <ActionForm
                      action={cancelInvite.bind(null, tenantSlug, i.id)}
                      submit="Cancel"
                      variant="ghost"
                      size="sm"
                    />
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
