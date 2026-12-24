import { saveOutletAction } from "@/app/[tenantSlug]/owner/outlets/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { getOutlets, type Outlet } from "@/db/queries/outlets";
import { requirePermission } from "@/lib/tenant-context";

export default async function OutletsPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant } = await requirePermission(tenantSlug, "administer");
  const outlets = await getOutlets(tenant.id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Outlets"
        description="Each outlet has its own tables, staff, bills and cash. The menu is shared."
      />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {outlets.map((outlet) => (
          <Card key={outlet.id}>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>{outlet.name}</CardTitle>
              {!outlet.isActive && <Badge className="bg-slate-100 text-slate-600">Closed</Badge>}
            </CardHeader>
            <CardContent>
              <ActionForm
                action={saveOutletAction.bind(null, tenantSlug, outlet.id)}
                submit="Save outlet"
                successMessage="Saved"
              >
                <OutletFields outlet={outlet} />
              </ActionForm>
            </CardContent>
          </Card>
        ))}
        <Card>
          <CardHeader>
            <CardTitle>New outlet</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm action={saveOutletAction.bind(null, tenantSlug, null)} submit="Add outlet">
              <OutletFields />
            </ActionForm>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function OutletFields({ outlet }: { outlet?: Outlet }) {
  const id = (field: string) => `${field}-${outlet?.id ?? "new"}`;
  return (
    <>
      <FormField label="Name" htmlFor={id("name")}>
        <Input id={id("name")} name="name" defaultValue={outlet?.name} required />
      </FormField>
      <FormField label="Address (printed on bills)" htmlFor={id("address")}>
        <Input id={id("address")} name="address" defaultValue={outlet?.address ?? ""} />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Phone" htmlFor={id("phone")}>
          <Input id={id("phone")} name="phone" inputMode="tel" defaultValue={outlet?.phone ?? ""} />
        </FormField>
        <FormField label="Bill letters (1 to 3)" htmlFor={id("prefix")}>
          <Input id={id("prefix")} name="billPrefix" maxLength={3} defaultValue={outlet?.billPrefix} placeholder="MG" required />
        </FormField>
        <FormField label="GSTIN" htmlFor={id("gstin")}>
          <Input id={id("gstin")} name="gstin" defaultValue={outlet?.gstin ?? ""} />
        </FormField>
        <FormField label="FSSAI number" htmlFor={id("fssai")}>
          <Input id={id("fssai")} name="fssaiNumber" inputMode="numeric" defaultValue={outlet?.fssaiNumber ?? ""} />
        </FormField>
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" name="acceptingOrders" defaultChecked={outlet?.acceptingOrders ?? true} />
        Taking online orders now
      </label>
      {outlet && (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" name="isActive" defaultChecked={outlet.isActive} />
          Outlet is open for business
        </label>
      )}
    </>
  );
}
