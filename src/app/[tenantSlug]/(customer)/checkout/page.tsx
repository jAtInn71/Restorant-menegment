import { getTenantContext } from "@/lib/tenant-context";
import { getTables } from "@/db/queries/tables";
import { CheckoutForm } from "@/app/[tenantSlug]/(customer)/checkout/checkout-form";

export default async function CheckoutPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const { tenant, userId } = await getTenantContext(tenantSlug);
  if (!tenant) return null;

  const tables = await getTables(tenant.id);

  return (
    <CheckoutForm
      tenantSlug={tenantSlug}
      isLoggedIn={!!userId}
      currency={tenant.currency}
      tables={tables.map((t) => ({ id: t.id, name: t.name }))}
    />
  );
}
