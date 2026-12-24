import { MaterialFields } from "@/app/[tenantSlug]/staff/stock/material-fields";
import { saveMaterialAction } from "@/app/[tenantSlug]/staff/stock-actions";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { getStock } from "@/db/queries/stock";
import { requirePermission } from "@/lib/tenant-context";

export default async function NewMaterialPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, outlet } = await requirePermission(tenantSlug, "manageStock");
  const categories = [...new Set((await getStock(tenant.id, outlet.id)).flatMap((m) => m.category ?? []))];
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Add material" description="Shared by all outlets. Each outlet has its own stock of it." />
      <Card className="max-w-xl">
        <CardContent className="pt-5">
          <ActionForm action={saveMaterialAction.bind(null, tenantSlug, outlet.id, null)} submit="Add material">
            <MaterialFields categories={categories} />
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
