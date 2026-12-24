import type { ReactNode } from "react";
import { requireTenantRole } from "@/lib/tenant-context";
import { DashboardShell } from "@/components/layout/dashboard-shell";

export default async function ManagerLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const { tenant } = await requireTenantRole(tenantSlug, ["manager", "owner"]);

  return (
    <DashboardShell
      title={tenant.name}
      navItems={[
        { href: `/${tenantSlug}/manager`, label: "Dashboard", exact: true },
        { href: `/${tenantSlug}/manager/orders`, label: "Orders" },
        { href: `/${tenantSlug}/manager/tables`, label: "Tables" },
        { href: `/${tenantSlug}/manager/sales`, label: "Sales" },
      ]}
    >
      {children}
    </DashboardShell>
  );
}
