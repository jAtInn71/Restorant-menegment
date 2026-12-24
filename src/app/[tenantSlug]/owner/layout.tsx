import type { ReactNode } from "react";
import { requireTenantRole } from "@/lib/tenant-context";
import { DashboardShell } from "@/components/layout/dashboard-shell";

export default async function OwnerLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const { tenant } = await requireTenantRole(tenantSlug, ["owner"]);

  return (
    <DashboardShell
      title={tenant.name}
      navItems={[
        { href: `/${tenantSlug}/owner`, label: "Dashboard", exact: true },
        { href: `/${tenantSlug}/owner/menu`, label: "Menu" },
        { href: `/${tenantSlug}/owner/tables`, label: "Tables" },
        { href: `/${tenantSlug}/owner/team`, label: "Team" },
        { href: `/${tenantSlug}/manager/orders`, label: "Orders" },
      ]}
    >
      {children}
    </DashboardShell>
  );
}
