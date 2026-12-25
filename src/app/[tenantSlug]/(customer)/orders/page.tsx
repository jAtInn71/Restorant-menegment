import Link from "next/link";
import { redirect } from "next/navigation";
import { getTenantContext } from "@/lib/tenant-context";
import { channelFor } from "@/lib/messaging";
import { getOrdersForCustomer } from "@/db/queries/orders";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { formatCurrency, formatDateTime } from "@/lib/format";

export default async function CustomerOrdersPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const { tenant, userId } = await getTenantContext(tenantSlug);
  if (!tenant) return null;
  if (!userId) redirect(`${channelFor("login_code") ? "/login/phone" : "/login"}?callbackUrl=/${tenantSlug}/orders`);

  const orders = await getOrdersForCustomer(tenant.id, userId);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="My orders" />
      {orders.length === 0 ? (
        <EmptyState title="No orders yet" description="Your past orders will show up here." />
      ) : (
        <div className="flex flex-col gap-3">
          {orders.map((order) => (
            <Link key={order.id} href={`/${tenantSlug}/orders/${order.id}`}>
              <Card className="transition-colors hover:border-accent">
                <CardContent className="flex items-center justify-between p-4">
                  <div>
                    <p className="font-medium text-slate-900">Order #{order.id.slice(0, 8).toUpperCase()}</p>
                    <p className="text-sm text-slate-500">{formatDateTime(order.createdAt, tenant.timezone)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-medium text-slate-900">{formatCurrency(order.total, tenant.currency)}</span>
                    <StatusBadge status={order.status} />
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
