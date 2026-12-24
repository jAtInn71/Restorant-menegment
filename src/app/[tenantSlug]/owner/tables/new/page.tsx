import { requireTenantRole } from "@/lib/tenant-context";
import { PageHeader } from "@/components/ui/page-header";
import { TableForm } from "@/app/[tenantSlug]/owner/tables/table-form";
import { createTableAction } from "@/app/[tenantSlug]/owner/tables/actions";

export default async function NewTablePage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  await requireTenantRole(tenantSlug, ["owner"]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Add table" />
      <TableForm action={createTableAction.bind(null, tenantSlug)} />
    </div>
  );
}
