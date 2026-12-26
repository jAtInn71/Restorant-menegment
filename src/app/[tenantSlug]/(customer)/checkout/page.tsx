import { CheckoutForm } from "@/app/[tenantSlug]/(customer)/checkout/checkout-form";
import { EmptyState } from "@/components/ui/empty-state";
import { getDeliveryAreas } from "@/db/queries/deliveries";
import { getLastContact } from "@/db/queries/orders";
import { getOutlets } from "@/db/queries/outlets";
import { getUser } from "@/db/queries/users";
import { getText } from "@/lib/language";
import { currentTable } from "@/lib/table-cookie";
import { getTenantAccount, getTenantContext } from "@/lib/tenant-context";

export default async function CheckoutPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, userId } = await getTenantContext(tenantSlug);
  if (!tenant) return null;

  const seat = await currentTable(tenant.id);
  const outlets = (await getOutlets(tenant.id, { onlyActive: true })).filter((o) => o.acceptingOrders);
  const open = seat ? seat.outlet.acceptingOrders : outlets.length > 0;
  if (!open || !(await getTenantAccount(tenant.id)).canChange) {
    const { t } = await getText();
    return <EmptyState title={t("Not taking online orders right now")} description={t("Please order at the counter.")} />;
  }
  const [user, last] = userId ? [await getUser(userId), await getLastContact(tenant.id, userId)] : [null, null];

  return (
    <CheckoutForm
      tenantSlug={tenantSlug}
      tenant={{
        currency: tenant.currency,
        taxRate: tenant.taxRate,
        pricesIncludeTax: tenant.pricesIncludeTax,
        roundOff: tenant.roundOff,
      }}
      tableName={seat?.table.name}
      contact={{ name: last?.name ?? user?.name ?? "", phone: last?.phone ?? user?.phone ?? "", address: last?.address ?? "" }}
      outlets={await Promise.all(
        outlets.map(async ({ id, name, address }) => ({
          id,
          name,
          address,
          areas: await getDeliveryAreas(id, { onlyActive: true }),
        })),
      )}
    />
  );
}
