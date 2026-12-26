import type { ReactNode } from "react";
import {
  BuildingStorefrontIcon,
  ClipboardDocumentListIcon,
  CubeIcon,
  IdentificationIcon,
  SunIcon,
  TruckIcon,
  UserCircleIcon,
  UserGroupIcon,
} from "@heroicons/react/24/outline";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { requireSupplierAccess } from "@/lib/supplier-context";

/** Only offers links. Each page and action checks access itself. */
export default async function SupplierLayout({ children, params }: { children: ReactNode; params: Promise<{ organizationId: string }> }) {
  const { organization, role, base } = await requireSupplierAccess((await params).organizationId);
  const links = [
    { href: base, label: "Today", icon: SunIcon, exact: true, group: "Work" },
    { href: `${base}/orders`, label: "Orders", icon: ClipboardDocumentListIcon, group: "Work" },
    { href: `${base}/deliveries`, label: "Deliveries", icon: TruckIcon, group: "Work" },
    { href: `${base}/customers`, label: "Restaurants", icon: BuildingStorefrontIcon, group: "Work" },
    { href: `${base}/products`, label: "Products", icon: CubeIcon, group: "Company" },
    ...(role === "owner"
      ? [
          { href: `${base}/company`, label: "Company details", icon: IdentificationIcon, group: "Company" },
          { href: `${base}/team`, label: "Team", icon: UserGroupIcon, group: "Company" },
        ]
      : []),
    { href: "/account", label: "Your account", icon: UserCircleIcon, group: "Company" },
  ];
  return (
    <DashboardShell title={organization.name} header={<p className="text-xs text-slate-500">Supplier</p>} navItems={links}>
      {children}
    </DashboardShell>
  );
}
