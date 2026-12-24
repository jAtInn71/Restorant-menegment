import { getOutlets } from "@/db/queries/outlets";
import { getTables } from "@/db/queries/tables";
import { getTenantAccount, getTenantContext } from "@/lib/tenant-context";
import { CheckoutForm } from "@/app/[tenantSlug]/(customer)/checkout/checkout-form";
import { EmptyState } from "@/components/ui/empty-state";

export default async function CheckoutPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const { tenant, userId } = await getTenantContext(tenantSlug);
  if (!tenant) return null;

  const outlets = (await getOutlets(tenant.id, { onlyActive: true })).filter((o) => o.acceptingOrders);
  if (outlets.length === 0 || !(await getTenantAccount(tenant.id)).canChange) {
    return <EmptyState title="Not taking online orders right now" description="Please order at the counter." />;
  }

  return (
    <CheckoutForm
      tenantSlug={tenantSlug}
      isLoggedIn={!!userId}
      tenant={{
        currency: tenant.currency,
        taxRate: tenant.taxRate,
        pricesIncludeTax: tenant.pricesIncludeTax,
        roundOff: tenant.roundOff,
      }}
      outlets={await Promise.all(
        outlets.map(async ({ id, name, address }) => ({
          id,
          name,
          address,
          tables: (await getTables(tenant.id, id)).map((t) => ({ id: t.id, name: t.name })),
        })),
      )}
    />
  );
}
