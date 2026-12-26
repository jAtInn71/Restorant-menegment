import { OfflinePad } from "@/app/[tenantSlug]/staff/offline/offline-pad";
import { PageHeader } from "@/components/ui/page-header";
import { getMenuCategories, getMenuItems } from "@/db/queries/menu";
import { getTables } from "@/db/queries/tables";
import { requirePermission } from "@/lib/tenant-context";

/** Kept on the device by public/sw.js, so it must work without asking the server for anything. */
export default async function OfflinePage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, outlet } = await requirePermission(tenantSlug, "takeOrders");
  const [categories, items, tables] = await Promise.all([
    getMenuCategories(tenant.id),
    getMenuItems(tenant.id, { onlyAvailable: true }),
    getTables(tenant.id, outlet.id),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Take orders without internet" description={`${outlet.name}. Orders are kept on this device and sent once there is a connection.`} />
      <OfflinePad
        tenantSlug={tenantSlug}
        outletId={outlet.id}
        currency={tenant.currency}
        categories={categories}
        items={items}
        tables={tables.map(({ id, name }) => ({ id, name }))}
      />
    </div>
  );
}
