import { saveAreaAction } from "@/app/[tenantSlug]/owner/delivery/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { getDeliveryAreas, getDrivers } from "@/db/queries/deliveries";
import type { DeliveryArea } from "@/lib/delivery";
import { requirePermission } from "@/lib/tenant-context";

export default async function DeliveryAreasPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, outlet } = await requirePermission(tenantSlug, "delivery");
  const [areas, drivers] = await Promise.all([getDeliveryAreas(outlet.id), getDrivers(tenant.id, outlet.id)]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Delivery areas"
        description={`${outlet.name}. Guests can order a delivery as soon as one area is switched on. The restaurant's tax rate also counts for the charge.`}
      />
      {drivers.length === 0 && (
        <p className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-900">
          No drivers at this outlet yet. The owner can invite them under Team with the role Driver.
        </p>
      )}
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        {areas.map((area) => (
          <Card key={area.id}>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>{area.name}</CardTitle>
              {!area.isActive && <Badge className="bg-slate-100 text-slate-600">Off</Badge>}
            </CardHeader>
            <CardContent>
              <ActionForm action={saveAreaAction.bind(null, tenantSlug, outlet.id, area.id)} submit="Save" successMessage="Saved">
                <AreaFields area={area} />
              </ActionForm>
            </CardContent>
          </Card>
        ))}
        <Card>
          <CardHeader>
            <CardTitle>New area</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm action={saveAreaAction.bind(null, tenantSlug, outlet.id, null)} submit="Add area">
              <AreaFields />
            </ActionForm>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function AreaFields({ area }: { area?: DeliveryArea & { isActive: boolean } }) {
  const id = (field: string) => `${field}-${area?.id ?? "new"}`;
  const amount = (value?: string | null) => (value ? String(Number(value)) : "");
  return (
    <>
      <FormField label="Name" htmlFor={id("name")}>
        <Input id={id("name")} name="name" defaultValue={area?.name} placeholder="Indiranagar, up to 3 km" required />
      </FormField>
      <div className="grid grid-cols-2 gap-3">
        <FormField label="Charge (₹)" htmlFor={id("charge")}>
          <Input id={id("charge")} name="charge" inputMode="decimal" defaultValue={amount(area?.charge)} placeholder="0" />
        </FormField>
        <FormField label="Smallest order (₹)" htmlFor={id("min")}>
          <Input id={id("min")} name="minOrder" inputMode="decimal" defaultValue={amount(area?.minOrder)} placeholder="0" />
        </FormField>
      </div>
      <FormField label="Free delivery from (₹, optional)" htmlFor={id("free")}>
        <Input id={id("free")} name="freeFrom" inputMode="decimal" defaultValue={amount(area?.freeFrom)} />
      </FormField>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" name="isActive" defaultChecked={area?.isActive ?? true} className="h-4 w-4" />
        We deliver here
      </label>
    </>
  );
}
