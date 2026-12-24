import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { getTenantBySlug } from "@/lib/tenant-context";
import { CartProvider } from "@/components/cart/cart-provider";
import { PublicHeader } from "@/components/layout/public-header";

export default async function CustomerLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const tenant = await getTenantBySlug(tenantSlug);
  if (!tenant) notFound();

  const session = await auth();

  return (
    <CartProvider tenantSlug={tenantSlug}>
      <PublicHeader tenantName={tenant.name} tenantSlug={tenantSlug} isLoggedIn={!!session?.user} />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">{children}</main>
    </CartProvider>
  );
}
