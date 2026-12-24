import { listAllTenants } from "@/db/queries/tenants";
import { PageHeader } from "@/components/ui/page-header";
import { DataTable } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/badge";
import { ToggleActiveButton } from "@/app/admin/tenants/toggle-active-button";
import { formatDate } from "@/lib/format";

export default async function AdminTenantsPage() {
  const tenants = await listAllTenants();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Restaurants" />
      <DataTable
        rowKey={(t) => t.id}
        rows={tenants}
        columns={[
          { header: "Name", cell: (t) => t.name },
          { header: "Slug", cell: (t) => `/${t.slug}` },
          { header: "Created", cell: (t) => formatDate(t.createdAt) },
          {
            header: "Status",
            cell: (t) => (
              <Badge className={t.isActive ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}>
                {t.isActive ? "Active" : "Inactive"}
              </Badge>
            ),
          },
          {
            header: "",
            className: "text-right",
            cell: (t) => <ToggleActiveButton tenantId={t.id} isActive={t.isActive} />,
          },
        ]}
      />
    </div>
  );
}
