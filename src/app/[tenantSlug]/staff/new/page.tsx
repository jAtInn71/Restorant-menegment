import { tableLabel } from "@/lib/order-label";
import { notFound } from "next/navigation";
import { placeStaffOrder } from "@/app/[tenantSlug]/staff/actions";
import { OrderPad } from "@/app/[tenantSlug]/staff/order-pad";
import { PageHeader } from "@/components/ui/page-header";
import { getDeliveryAreas } from "@/db/queries/deliveries";
import { getMenuCategories, getMenuItems } from "@/db/queries/menu";
import { getShortDishes } from "@/db/queries/stock";
import { getTableById } from "@/db/queries/tables";
import { requirePermission } from "@/lib/tenant-context";

export default async function NewStaffOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ table?: string; type?: string }>;
}) {
  const { tenantSlug } = await params;
  const { table: tableId, type } = await searchParams;
  const { tenant, outlet, actor, account } = await requirePermission(tenantSlug, "takeOrders");
  const [table, categories, items, short, areas] = await Promise.all([
    tableId ? getTableById(actor, tableId) : null,
    getMenuCategories(tenant.id),
    getMenuItems(tenant.id, { onlyAvailable: true }),
    account.modules.includes("materials") ? getShortDishes(tenant.id, outlet.id) : [],
    type === "delivery" ? getDeliveryAreas(outlet.id, { onlyActive: true }) : [],
  ]);
  if (tableId && !table) notFound();
  const delivery = !table && areas.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={table ? tableLabel(table.name) : delivery ? "New delivery" : "New takeaway"} description={outlet.name} />
      <OrderPad
        items={items}
        short={[...short]}
        categories={categories}
        currency={tenant.currency}
        ask={table ? "guests" : delivery ? "delivery" : "takeaway"}
        areas={areas}
        orderBase={`/${tenantSlug}/staff/orders`}
        waiting={{
          tenantSlug,
          outletId: outlet.id,
          label: table ? tableLabel(table.name) : delivery ? "Delivery" : "Takeaway",
          order: { orderType: table ? "dine_in" : delivery ? "delivery" : "takeaway", tableId: table?.id },
        }}
        send={async (guest, lines, requestKey) => {
          "use server";
          return placeStaffOrder(
            tenantSlug,
            outlet.id,
            { ...guest, orderType: table ? "dine_in" : delivery ? "delivery" : "takeaway", tableId: table?.id },
            lines,
            requestKey,
          );
        }}
      />
    </div>
  );
}
