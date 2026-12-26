import { redirect } from "next/navigation";
import { addStaffItems } from "@/app/[tenantSlug]/staff/actions";
import { OrderPad } from "@/app/[tenantSlug]/staff/order-pad";
import { loadStaffOrder } from "@/app/[tenantSlug]/staff/orders/[orderId]/load-order";
import { PageHeader } from "@/components/ui/page-header";
import { getMenuCategories, getMenuItems } from "@/db/queries/menu";
import { getShortDishes } from "@/db/queries/stock";
import { orderLabel } from "@/lib/order-label";

export default async function AddItemsPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; orderId: string }>;
}) {
  const { tenantSlug, orderId } = await params;
  const { tenant, outlet, order, bill, account } = await loadStaffOrder(tenantSlug, orderId);
  const orderBase = `/${tenantSlug}/staff/orders`;
  if (bill || order.status === "completed" || order.status === "cancelled") redirect(`${orderBase}/${orderId}`);
  const [categories, items, short] = await Promise.all([
    getMenuCategories(tenant.id),
    getMenuItems(tenant.id, { onlyAvailable: true }),
    account.modules.includes("materials") ? getShortDishes(tenant.id, outlet.id) : [],
  ]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={`Add items · ${orderLabel(order)}`} description={outlet.name} />
      <OrderPad
        items={items}
        short={[...short]}
        categories={categories}
        currency={tenant.currency}
        ask={null}
        orderBase={orderBase}
        waiting={{ tenantSlug, outletId: outlet.id, label: orderLabel(order), order: { orderId } }}
        send={async (_guest, lines, requestKey) => {
          "use server";
          return addStaffItems(tenantSlug, outlet.id, orderId, lines, requestKey);
        }}
      />
    </div>
  );
}
