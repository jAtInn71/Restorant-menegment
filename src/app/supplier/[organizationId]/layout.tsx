import type { ReactNode } from "react";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { requireSupplierAccess } from "@/lib/supplier-context";

/** Only offers links. Each page and action checks access itself. */
export default async function SupplierLayout({ children, params }: { children: ReactNode; params: Promise<{ organizationId: string }> }) {
  const { organization, role, base } = await requireSupplierAccess((await params).organizationId);
  const links = [
    { href: base, label: "Today", exact: true, group: "Work" },
    { href: `${base}/orders`, label: "Orders", group: "Work" },
    { href: `${base}/deliveries`, label: "Deliveries", group: "Work" },
    { href: `${base}/customers`, label: "Restaurants", group: "Work" },
    { href: `${base}/products`, label: "Products", group: "Company" },
    ...(role === "owner"
      ? [
          { href: `${base}/company`, label: "Company details", group: "Company" },
          { href: `${base}/team`, label: "Team", group: "Company" },
        ]
      : []),
    { href: "/account", label: "Your account", group: "Company" },
  ];
  return (
    <DashboardShell title={organization.name} header={<p className="text-xs text-slate-500">Supplier</p>} navItems={links}>
      {children}
    </DashboardShell>
  );
}
