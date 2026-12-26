import type { ReactNode } from "react";
import {
  BuildingStorefrontIcon,
  ClockIcon,
  Cog6ToothIcon,
  DocumentTextIcon,
  HeartIcon,
  HomeIcon,
  LifebuoyIcon,
  MegaphoneIcon,
  PhoneIcon,
  TagIcon,
  TruckIcon,
  UserCircleIcon,
  UserGroupIcon,
} from "@heroicons/react/24/outline";
import { DashboardShell, type DashboardNavItem } from "@/components/layout/dashboard-shell";
import { PLATFORM_ROLE_LABELS, platformCan, type PlatformPermission } from "@/lib/platform";
import { requirePlatform } from "@/lib/platform-context";

const LINKS: { path: string; label: string; needs: PlatformPermission; exact?: boolean; group: string; icon: DashboardNavItem["icon"] }[] = [
  { group: "Business", path: "", label: "Dashboard", icon: HomeIcon, needs: "view", exact: true },
  { group: "Business", path: "/restaurants", label: "Restaurants", icon: BuildingStorefrontIcon, needs: "view" },
  { group: "Business", path: "/suppliers", label: "Suppliers", icon: TruckIcon, needs: "view" },
  { group: "Business", path: "/leads", label: "Demo requests", icon: PhoneIcon, needs: "sell" },
  { group: "Business", path: "/tickets", label: "Questions", icon: LifebuoyIcon, needs: "support" },
  { group: "Money", path: "/invoices", label: "Invoices", icon: DocumentTextIcon, needs: "billing" },
  { group: "Money", path: "/plans", label: "Plans", icon: TagIcon, needs: "billing" },
  { group: "Platform", path: "/users", label: "People", icon: UserGroupIcon, needs: "support" },
  { group: "Platform", path: "/announcements", label: "Announcements", icon: MegaphoneIcon, needs: "manage" },
  { group: "Platform", path: "/audit", label: "History", icon: ClockIcon, needs: "manage" },
  { group: "Platform", path: "/health", label: "System health", icon: HeartIcon, needs: "view" },
  { group: "Platform", path: "/settings", label: "Settings", icon: Cog6ToothIcon, needs: "manage" },
];

/** Only offers links. Each page and action checks access itself. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const { role } = await requirePlatform("view");
  return (
    <DashboardShell
      title="Platform admin"
      header={<p className="text-xs text-slate-500">{PLATFORM_ROLE_LABELS[role]}</p>}
      navItems={[
        ...LINKS.filter((l) => platformCan(role, l.needs)).map((l) => ({ href: `/admin${l.path}`, label: l.label, exact: l.exact, group: l.group, icon: l.icon })),
        { href: "/account", label: "Your account", icon: UserCircleIcon, group: "Platform" },
      ]}
    >
      {children}
    </DashboardShell>
  );
}
