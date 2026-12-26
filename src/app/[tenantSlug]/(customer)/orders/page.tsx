import Link from "next/link";
import { redirect } from "next/navigation";
import { getTenantContext } from "@/lib/tenant-context";
import { channelFor } from "@/lib/messaging";
import { getOrdersForCustomer } from "@/db/queries/orders";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { shortId } from "@/lib/order-label";
import { Card, CardContent } from "@/components/ui/card";
import { getText } from "@/lib/language";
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

  const { t, any, locale } = await getText();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("My orders")} />
      {orders.length === 0 ? (
        <EmptyState title={t("No orders yet")} description={t("Your past orders will show up here.")} />
      ) : (
        <div className="flex flex-col gap-3">
          {orders.map((order) => (
            <Link key={order.id} href={`/${tenantSlug}/orders/${order.id}`}>
              <Card className="transition-colors hover:border-accent">
                <CardContent className="flex items-center justify-between p-4">
                  <div>
                    <p className="font-medium text-slate-900">{t("Order {number}", { number: shortId(order.id) })}</p>
                    <p className="text-sm text-slate-500">{formatDateTime(order.createdAt, tenant.timezone, locale)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-medium text-slate-900">{formatCurrency(order.total, tenant.currency)}</span>
                    <StatusBadge status={order.status} say={any} />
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
