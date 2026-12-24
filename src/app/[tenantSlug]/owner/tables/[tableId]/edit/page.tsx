import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/tenant-context";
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
  const { outlet, actor } = await requirePermission(tenantSlug, "tables");
  const table = await getTableById(actor, tableId);
  if (!table) notFound();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Edit table" description={outlet.name} />
      <TableForm action={updateTableAction.bind(null, tenantSlug, outlet.id, tableId)} table={table} />
    </div>
  );
}
