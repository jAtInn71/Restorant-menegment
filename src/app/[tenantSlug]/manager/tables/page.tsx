import { requireTenantRole } from "@/lib/tenant-context";
import { getTables } from "@/db/queries/tables";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TableStatusControls } from "@/app/[tenantSlug]/manager/tables/table-status-controls";

const STATUS_BADGE: Record<string, string> = {
  available: "bg-emerald-100 text-emerald-800",
  occupied: "bg-red-100 text-red-800",
  reserved: "bg-amber-100 text-amber-800",
  cleaning: "bg-slate-100 text-slate-600",
};

export default async function ManagerTablesPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const { tenant } = await requireTenantRole(tenantSlug, ["manager", "owner"]);

  const tables = await getTables(tenant.id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Tables" />

      {tables.length === 0 ? (
        <EmptyState title="No tables yet" description="Ask the owner to add tables from the owner dashboard." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tables.map((table) => (
            <Card key={table.id}>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle>{table.name}</CardTitle>
                <Badge className={STATUS_BADGE[table.status] ?? "bg-slate-100 text-slate-600"}>{table.status}</Badge>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <p className="text-sm text-slate-500">Seats {table.capacity}</p>
                <TableStatusControls tenantSlug={tenantSlug} tableId={table.id} status={table.status} />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
