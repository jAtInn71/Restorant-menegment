import type { ReactNode } from "react";
import { switchOutlet } from "@/app/[tenantSlug]/staff/actions";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AccountNotices } from "@/components/layout/account-notices";
import { OutletSwitcher } from "@/components/layout/outlet-switcher";
import { can, moduleFor, type Permission } from "@/lib/permissions";
import { requirePermission } from "@/lib/tenant-context";

const LINKS: { group: string; path: string; label: string; needs: Permission; exact?: boolean }[] = [
  { group: "Service", path: "owner", label: "Overview", needs: "administer", exact: true },
  { group: "Service", path: "manager", label: "Today", needs: "adjust", exact: true },
  { group: "Service", path: "staff", label: "Tables & orders", needs: "takeOrders", exact: true },
  { group: "Service", path: "staff/deliveries", label: "Deliveries", needs: "deliver" },
  { group: "Service", path: "staff/bookings", label: "Bookings", needs: "bookings" },
  { group: "Service", path: "staff/kitchen", label: "Kitchen", needs: "viewKitchen" },
  { group: "Service", path: "staff/shift", label: "Cash shift", needs: "takePayment" },
  { group: "Materials", path: "staff/stock", label: "Stock", needs: "viewStock" },
  { group: "Materials", path: "staff/purchases", label: "Purchases", needs: "viewStock" },
  { group: "Materials", path: "staff/suppliers", label: "Suppliers", needs: "viewStock" },
  { group: "Materials", path: "staff/waste", label: "Waste", needs: "recordWaste" },
  { group: "Materials", path: "staff/counts", label: "Stock count", needs: "viewStock" },
  { group: "Materials", path: "manager/recipes", label: "Recipes & profit", needs: "recipes" },
  { group: "Reports", path: "staff/report", label: "Day report", needs: "reports" },
  { group: "Reports", path: "staff/stock-report", label: "Stock report", needs: "viewStock" },
  { group: "Reports", path: "manager/orders", label: "All orders", needs: "adjust" },
  { group: "Reports", path: "manager/sales", label: "Sales", needs: "adjust" },
  { group: "Setup", path: "owner/menu", label: "Menu", needs: "menu" },
  { group: "Setup", path: "owner/tables", label: "Table setup", needs: "tables" },
  { group: "Setup", path: "owner/delivery", label: "Delivery areas", needs: "delivery" },
  { group: "Setup", path: "owner/payments", label: "Online payment", needs: "administer" },
  { group: "Setup", path: "owner/outlets", label: "Outlets", needs: "administer" },
  { group: "Setup", path: "owner/team", label: "Team", needs: "administer" },
  { group: "Setup", path: "owner/activity", label: "Activity", needs: "administer" },
  { group: "Setup", path: "owner/settings", label: "Settings", needs: "administer" },
  { group: "Account", path: "owner/subscription", label: "Subscription", needs: "administer" },
  { group: "Account", path: "owner/support", label: "Help", needs: "administer" },
];

/** The frame around every staff screen. It only offers links; each page checks access itself. */
export async function StaffShell({ tenantSlug, children }: { tenantSlug: string; children: ReactNode }) {
  const ctx = await requirePermission(tenantSlug, null);
  const { tenant, role, outlet, outlets, account, support } = ctx;
  const included = (needs: Permission) => {
    const needed = moduleFor(needs);
    return !needed || account.modules.includes(needed);
  };
  return (
    <DashboardShell
      title={tenant.name}
      navItems={LINKS.filter((l) => can(role, l.needs) && included(l.needs)).map((l) => ({
        href: `/${tenantSlug}/${l.path}`,
        label: l.label,
        group: l.group,
        exact: l.exact,
      }))}
      header={
        outlets.length > 1 ? (
          <OutletSwitcher
            action={switchOutlet.bind(null, tenantSlug)}
            outlets={outlets.map(({ id, name }) => ({ id, name }))}
            current={outlet.id}
          />
        ) : (
          <p className="text-xs text-slate-500">{outlet.name}</p>
        )
      }
    >
      <AccountNotices tenant={tenant} account={account} role={role} support={support} />
      {children}
    </DashboardShell>
  );
}
