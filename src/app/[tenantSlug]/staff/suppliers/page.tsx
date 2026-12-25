import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getSuppliers } from "@/db/queries/purchases";
import { getConnectedSuppliers } from "@/db/queries/supplier-connections";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/tenant-context";

export default async function SuppliersPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, role } = await requirePermission(tenantSlug, "viewStock");
  const [suppliers, connected] = await Promise.all([getSuppliers(tenant.id), getConnectedSuppliers(tenant.id)]);
  const base = `/${tenantSlug}/staff/suppliers`;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Suppliers"
        actions={
          can(role, "manageStock") && (
            <Link href={`${base}/new`} className={buttonVariants("primary", "sm")}>
              Add supplier
            </Link>
          )
        }
      />
      {suppliers.length === 0 ? (
        <EmptyState title="No suppliers yet" description="Add the people and shops you buy from." />
      ) : (
        <DataTable
          rowKey={(s) => s.id}
          rows={suppliers}
          columns={[
            {
              header: "Name",
              cell: (s) => (
                <Link href={`${base}/${s.id}`} className="font-medium text-accent hover:underline">
                  {s.name}
                  {!s.isActive && <span className="font-normal text-slate-500"> (not in use)</span>}
                </Link>
              ),
            },
            { header: "Contact", cell: (s) => s.contactName ?? "—" },
            { header: "Phone", cell: (s) => s.phone ?? "—" },
            { header: "Online orders", cell: (s) => (connected.has(s.id) ? "Connected" : "—") },
            { header: "Pay within", cell: (s) => (s.paymentDays > 0 ? `${s.paymentDays} days` : "On delivery") },
          ]}
        />
      )}
    </div>
  );
}
