import { resumeSupplierAction, suspendSupplierAction } from "@/app/admin/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { DetailsPanel } from "@/components/ui/details-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { searchOrganizations } from "@/db/queries/supplier-organizations";
import { formatDate } from "@/lib/format";
import { platformCan } from "@/lib/platform";
import { requirePlatform } from "@/lib/platform-context";

export default async function SuppliersAdminPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { role } = await requirePlatform("view");
  const q = (await searchParams).q?.trim().slice(0, 100);
  const rows = await searchOrganizations(q);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Suppliers" description="Companies that receive orders from restaurants" />
      <form className="flex flex-wrap gap-2">
        <Input name="q" defaultValue={q} placeholder="Name, email, phone or GSTIN" aria-label="Search" className="w-72" />
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      {rows.length === 0 ? (
        <EmptyState title="Nothing found" />
      ) : (
        <DataTable
          rowKey={(r) => r.organization.id}
          rows={rows}
          columns={[
            {
              header: "Company",
              cell: ({ organization: o }) => (
                <>
                  <p className="font-medium text-slate-900">{o.name}</p>
                  <p className="text-xs text-slate-500">{[o.email, o.phone, o.gstin].filter(Boolean).join(" · ")}</p>
                </>
              ),
            },
            { header: "Restaurants", cell: (r) => r.customers },
            { header: "Orders", cell: (r) => r.orders },
            { header: "Joined", cell: (r) => formatDate(r.organization.createdAt) },
            {
              header: "Status",
              cell: ({ organization: o }) => (o.suspendedAt ? <span className="text-red-700">Off: {o.suspendReason}</span> : "On"),
            },
            {
              header: "",
              cell: ({ organization: o }) =>
                platformCan(role, "manage") &&
                (o.suspendedAt ? (
                  <ActionForm action={resumeSupplierAction.bind(null, o.id)} submit="Switch on" size="sm" variant="outline" />
                ) : (
                  <DetailsPanel label="Switch off">
                    <ActionForm action={suspendSupplierAction.bind(null, o.id)} submit="Switch off" size="sm" variant="destructive">
                      <Input name="reason" placeholder="Reason, shown to the supplier" aria-label="Reason" required />
                    </ActionForm>
                  </DetailsPanel>
                )),
            },
          ]}
        />
      )}
    </div>
  );
}
