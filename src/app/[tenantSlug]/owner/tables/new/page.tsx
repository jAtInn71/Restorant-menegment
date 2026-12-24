import { requirePermission } from "@/lib/tenant-context";
import { PageHeader } from "@/components/ui/page-header";
import { TableForm } from "@/app/[tenantSlug]/owner/tables/table-form";
import { createTableAction } from "@/app/[tenantSlug]/owner/tables/actions";

export default async function NewTablePage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const { outlet } = await requirePermission(tenantSlug, "tables");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Add table" description={outlet.name} />
      <TableForm action={createTableAction.bind(null, tenantSlug, outlet.id)} />
    </div>
  );
}
