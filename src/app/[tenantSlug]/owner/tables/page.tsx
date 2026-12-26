import { tableLabel } from "@/lib/order-label";
import Link from "next/link";
import { requirePermission } from "@/lib/tenant-context";
import { getTables } from "@/db/queries/tables";
import { PageHeader } from "@/components/ui/page-header";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { deleteTableAction, renewCodeAction } from "@/app/[tenantSlug]/owner/tables/actions";
import { ActionForm } from "@/components/ui/action-form";

const STATUS_BADGE: Record<string, string> = {
  available: "bg-emerald-100 text-emerald-800",
  occupied: "bg-red-100 text-red-800",
  reserved: "bg-amber-100 text-amber-800",
  cleaning: "bg-slate-100 text-slate-600",
};

export default async function OwnerTablesPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const { tenant, outlet } = await requirePermission(tenantSlug, "tables");

  const tables = await getTables(tenant.id, outlet.id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Table setup"
        description={outlet.name}
        actions={
          <>
            {tables.length > 0 && (
              <Link href={`/${tenantSlug}/owner/tables/codes`} className={buttonVariants("outline", "sm")}>
                Print QR codes
              </Link>
            )}
            <Link href={`/${tenantSlug}/owner/tables/new`} className={buttonVariants("primary", "sm")}>
              Add table
            </Link>
          </>
        }
      />

      {tables.length === 0 ? (
        <EmptyState title="No tables yet" description="Add your first table to enable dine-in seating." />
      ) : (
        <DataTable
          rowKey={(table) => table.id}
          rows={tables}
          columns={[
            { header: "Name", cell: (table) => table.name },
            { header: "Capacity", cell: (table) => table.capacity },
            {
              header: "Status",
              cell: (table) => (
                <Badge className={STATUS_BADGE[table.status] ?? "bg-slate-100 text-slate-600"}>{table.status}</Badge>
              ),
            },
            {
              header: "",
              className: "text-right",
              cell: (table) => (
                <div className="flex justify-end gap-2">
                  <Link href={`/${tenantSlug}/owner/tables/${table.id}/edit`} className={buttonVariants("outline", "sm")}>
                    Edit
                  </Link>
                  <ActionForm
                    action={renewCodeAction.bind(null, tenantSlug, outlet.id, table.id)}
                    submit="New QR code"
                    variant="outline"
                    size="sm"
                    confirm={`Make a new QR code for ${tableLabel(table.name)}? The printed one stops working.`}
                  />
                  <ActionForm
                    action={deleteTableAction.bind(null, tenantSlug, outlet.id, table.id)}
                    submit="Delete"
                    variant="destructive"
                    size="sm"
                    confirm={`Delete ${tableLabel(table.name)}?`}
                  />
                </div>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
