import { getTenantBySlug } from "@/lib/tenant-context";
import { CartView } from "@/app/[tenantSlug]/(customer)/cart/cart-view";

export default async function CartPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const tenant = await getTenantBySlug(tenantSlug);
  if (!tenant) return null;

  return <CartView tenantSlug={tenantSlug} taxRate={Number(tenant.taxRate)} currency={tenant.currency} />;
}
