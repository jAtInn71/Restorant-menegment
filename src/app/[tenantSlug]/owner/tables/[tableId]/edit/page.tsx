import { notFound } from "next/navigation";
import { requireTenantRole } from "@/lib/tenant-context";
import { getTableById } from "@/db/queries/tables";
import { PageHeader } from "@/components/ui/page-header";
import { TableForm } from "@/app/[tenantSlug]/owner/tables/table-form";
import { updateTableAction } from "@/app/[tenantSlug]/owner/tables/actions";

export default async function EditTablePage({
  params,
}: {
  params: Promise<{ tenantSlug: string; tableId: string }>;
}) {
  const { tenantSlug, tableId } = await params;
  const { tenant } = await requireTenantRole(tenantSlug, ["owner"]);
  const table = await getTableById(tenant.id, tableId);
  if (!table) notFound();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Edit table" />
      <TableForm action={updateTableAction.bind(null, tenantSlug, tableId)} table={table} />
    </div>
  );
}
