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

  const { currency, taxRate, pricesIncludeTax, roundOff } = tenant;
  return <CartView tenantSlug={tenantSlug} tenant={{ currency, taxRate, pricesIncludeTax, roundOff }} />;
}
