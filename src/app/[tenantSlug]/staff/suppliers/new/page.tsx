import { saveSupplierAction } from "@/app/[tenantSlug]/staff/stock-actions";
import { SupplierFields } from "@/app/[tenantSlug]/staff/suppliers/supplier-fields";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { db } from "@/db";
import { getMaterialUnits } from "@/db/queries/materials";
import { requirePermission } from "@/lib/tenant-context";

export default async function NewSupplierPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, outlet } = await requirePermission(tenantSlug, "manageStock");
  const materials = await getMaterialUnits(db, tenant.id);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Add supplier" />
      <Card className="max-w-2xl">
        <CardContent className="pt-5">
          <ActionForm action={saveSupplierAction.bind(null, tenantSlug, outlet.id, null)} submit="Add supplier">
            <SupplierFields materials={materials} />
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
