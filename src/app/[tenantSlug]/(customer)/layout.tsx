import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { ActionForm } from "@/components/ui/action-form";
import { getOutlets } from "@/db/queries/outlets";
import { channelFor } from "@/lib/messaging";
import { currentTable } from "@/lib/table-cookie";
import { leaveTableAction } from "@/app/[tenantSlug]/(customer)/actions";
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

  const [session, outlets, seat] = [await auth(), await getOutlets(tenant.id, { onlyActive: true }), await currentTable(tenant.id)];

  return (
    <CartProvider tenantSlug={tenantSlug}>
      <PublicHeader
        tenantName={tenant.name}
        tenantSlug={tenantSlug}
        isLoggedIn={!!session?.user}
        takesBookings={outlets.some((o) => o.takesBookings)}
        canLogIn={channelFor("login_code") !== null}
      />
      {seat && (
        <div className="bg-accent text-accent-foreground">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-2 text-sm">
            <p>
              You are ordering for <strong>table {seat.table.name}</strong>
              {outlets.length > 1 && `, ${seat.outlet.name}`}
            </p>
            <ActionForm action={leaveTableAction.bind(null, tenantSlug)} submit="Not my table" variant="outline" size="sm" className="shrink-0 text-slate-900" />
          </div>
        </div>
      )}
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">{children}</main>
    </CartProvider>
  );
}
