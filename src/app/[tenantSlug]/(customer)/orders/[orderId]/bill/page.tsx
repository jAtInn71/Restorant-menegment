import { notFound } from "next/navigation";
import { getTenantBySlug } from "@/lib/tenant-context";
import { getOrderById } from "@/db/queries/orders";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { DownloadBillButton } from "@/app/[tenantSlug]/(customer)/orders/[orderId]/bill/download-bill-button";

export default async function BillPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; orderId: string }>;
}) {
  const { tenantSlug, orderId } = await params;
  const tenant = await getTenantBySlug(tenantSlug);
  if (!tenant) return null;

  const result = await getOrderById(tenant.id, orderId);
  if (!result) notFound();
  const { order, items } = result;

  const billData = {
    tenantName: tenant.name,
    tenantAddress: tenant.address,
    tenantPhone: tenant.phone,
    orderId: order.id,
    createdAt: order.createdAt,
    customerName: order.guestName ?? "Customer",
    tableNumber: order.tableNumber,
    orderType: order.orderType,
    items: items.map((item) => ({
      name: item.nameSnapshot,
      quantity: item.quantity,
      price: Number(item.priceSnapshot),
    })),
    subtotal: Number(order.subtotal),
    tax: Number(order.tax),
    total: Number(order.total),
    currency: tenant.currency,
  };

  return (
    <div className="mx-auto flex max-w-md flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{tenant.name}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <p className="text-slate-500">
            Order #{order.id.slice(0, 8).toUpperCase()} • {formatDateTime(order.createdAt)}
          </p>
          <div className="flex flex-col divide-y divide-slate-100">
            {items.map((item) => (
              <div key={item.id} className="flex justify-between py-2">
                <span>
                  {item.quantity} × {item.nameSnapshot}
                </span>
                <span>{formatCurrency(Number(item.priceSnapshot) * item.quantity, tenant.currency)}</span>
              </div>
            ))}
          </div>
          <div className="flex justify-between text-slate-600">
            <span>Subtotal</span>
            <span>{formatCurrency(order.subtotal, tenant.currency)}</span>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>Tax</span>
            <span>{formatCurrency(order.tax, tenant.currency)}</span>
          </div>
          <div className="flex justify-between text-base font-semibold text-slate-900">
            <span>Total</span>
            <span>{formatCurrency(order.total, tenant.currency)}</span>
          </div>
          <DownloadBillButton bill={billData} />
        </CardContent>
      </Card>
    </div>
  );
}
