import { requireTenantRole } from "@/lib/tenant-context";
import { getMembersForTenant } from "@/db/queries/memberships";
import { PageHeader } from "@/components/ui/page-header";
import { DataTable } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/badge";
import { AddMemberForm } from "@/app/[tenantSlug]/owner/team/add-member-form";
import { RemoveMemberButton } from "@/app/[tenantSlug]/owner/team/remove-member-button";

export default async function TeamPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const { tenant, userId } = await requireTenantRole(tenantSlug, ["owner"]);
  const members = await getMembersForTenant(tenant.id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Team" description="Manage who can access your restaurant's owner and manager tools." />
      <AddMemberForm tenantSlug={tenantSlug} />
      <DataTable
        rowKey={(m) => m.membership.id}
        rows={members}
        columns={[
          { header: "Name", cell: (m) => m.user.displayName ?? "—" },
          { header: "Email", cell: (m) => m.user.email },
          {
            header: "Role",
            cell: (m) => <Badge className="bg-slate-100 capitalize text-slate-700">{m.membership.role}</Badge>,
          },
          {
            header: "",
            className: "text-right",
            cell: (m) => (m.user.id === userId ? null : <RemoveMemberButton tenantSlug={tenantSlug} userId={m.user.id} />),
          },
        ]}
      />
    </div>
  );
}
