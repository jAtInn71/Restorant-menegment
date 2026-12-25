import type { ReactNode } from "react";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PLATFORM_ROLE_LABELS, platformCan, type PlatformPermission } from "@/lib/platform";
import { requirePlatform } from "@/lib/platform-context";

const LINKS: { path: string; label: string; needs: PlatformPermission; exact?: boolean; group: string }[] = [
  { group: "Business", path: "", label: "Dashboard", needs: "view", exact: true },
  { group: "Business", path: "/restaurants", label: "Restaurants", needs: "view" },
  { group: "Business", path: "/suppliers", label: "Suppliers", needs: "view" },
  { group: "Business", path: "/leads", label: "Demo requests", needs: "sell" },
  { group: "Business", path: "/tickets", label: "Questions", needs: "support" },
  { group: "Money", path: "/invoices", label: "Invoices", needs: "billing" },
  { group: "Money", path: "/plans", label: "Plans", needs: "billing" },
  { group: "Platform", path: "/users", label: "People", needs: "support" },
  { group: "Platform", path: "/announcements", label: "Announcements", needs: "manage" },
  { group: "Platform", path: "/audit", label: "History", needs: "manage" },
  { group: "Platform", path: "/health", label: "System health", needs: "view" },
  { group: "Platform", path: "/settings", label: "Settings", needs: "manage" },
];

/** Only offers links. Each page and action checks access itself. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const { role } = await requirePlatform("view");
  return (
    <DashboardShell
      title="Platform admin"
      header={<p className="text-xs text-slate-500">{PLATFORM_ROLE_LABELS[role]}</p>}
      navItems={[
        ...LINKS.filter((l) => platformCan(role, l.needs)).map((l) => ({ href: `/admin${l.path}`, label: l.label, exact: l.exact, group: l.group })),
        { href: "/account", label: "Your account", group: "Platform" },
      ]}
    >
      {children}
    </DashboardShell>
  );
}
