import type { ReactNode } from "react";
import { switchOutlet } from "@/app/[tenantSlug]/staff/actions";
import {
  ArchiveBoxIcon,
  ArrowDownTrayIcon,
  ArrowsRightLeftIcon,
  BanknotesIcon,
  BeakerIcon,
  BookOpenIcon,
  BuildingStorefrontIcon,
  CalendarDaysIcon,
  ChartBarIcon,
  ClipboardDocumentCheckIcon,
  ClipboardDocumentListIcon,
  ClockIcon,
  CodeBracketIcon,
  Cog6ToothIcon,
  CreditCardIcon,
  CubeIcon,
  CubeTransparentIcon,
  DocumentTextIcon,
  FireIcon,
  FingerPrintIcon,
  GiftIcon,
  HomeIcon,
  LifebuoyIcon,
  MapIcon,
  MapPinIcon,
  QrCodeIcon,
  QueueListIcon,
  ReceiptPercentIcon,
  ShoppingCartIcon,
  SunIcon,
  TrashIcon,
  TruckIcon,
  UserGroupIcon,
  WalletIcon,
} from "@heroicons/react/24/outline";
import { DashboardShell, type DashboardNavItem } from "@/components/layout/dashboard-shell";
import { AccountNotices } from "@/components/layout/account-notices";
import { WaitingOrders } from "@/components/layout/waiting-orders";
import { OutletSwitcher } from "@/components/layout/outlet-switcher";
import { can, moduleFor, type Permission } from "@/lib/permissions";
import { requirePermission } from "@/lib/tenant-context";

const LINKS: { group: string; path: string; label: string; needs: Permission; exact?: boolean; icon: DashboardNavItem["icon"] }[] = [
  { group: "Service", path: "owner", label: "Overview", icon: HomeIcon, needs: "administer", exact: true },
  { group: "Service", path: "manager", label: "Today", icon: SunIcon, needs: "adjust", exact: true },
  { group: "Service", path: "staff", label: "Tables & orders", icon: ClipboardDocumentListIcon, needs: "takeOrders", exact: true },
  { group: "Service", path: "staff/deliveries", label: "Deliveries", icon: TruckIcon, needs: "deliver" },
  { group: "Service", path: "staff/bookings", label: "Bookings", icon: CalendarDaysIcon, needs: "bookings" },
  { group: "Service", path: "staff/kitchen", label: "Kitchen", icon: FireIcon, needs: "viewKitchen" },
  { group: "Service", path: "staff/shift", label: "Cash shift", icon: BanknotesIcon, needs: "takePayment" },
  { group: "Staff", path: "staff/attendance", label: "Attendance", icon: FingerPrintIcon, needs: "clock" },
  { group: "Staff", path: "staff/salary", label: "Salary", icon: WalletIcon, needs: "payroll" },
  { group: "Materials", path: "staff/stock", label: "Stock", icon: CubeIcon, needs: "viewStock" },
  { group: "Materials", path: "staff/purchases", label: "Purchases", icon: ShoppingCartIcon, needs: "viewStock" },
  { group: "Materials", path: "staff/suppliers", label: "Suppliers", icon: BuildingStorefrontIcon, needs: "viewStock" },
  { group: "Materials", path: "staff/waste", label: "Waste", icon: TrashIcon, needs: "recordWaste" },
  { group: "Materials", path: "staff/counts", label: "Stock count", icon: ClipboardDocumentCheckIcon, needs: "viewStock" },
  { group: "Materials", path: "staff/batches", label: "Kitchen batches", icon: CubeTransparentIcon, needs: "makeBatches" },
  { group: "Materials", path: "staff/transfers", label: "Transfers", icon: ArrowsRightLeftIcon, needs: "viewStock" },
  { group: "Materials", path: "manager/recipes", label: "Recipes & profit", icon: BeakerIcon, needs: "recipes" },
  { group: "Reports", path: "staff/report", label: "Day report", icon: DocumentTextIcon, needs: "reports" },
  { group: "Reports", path: "staff/stock-report", label: "Stock report", icon: ArchiveBoxIcon, needs: "viewStock" },
  { group: "Reports", path: "staff/export", label: "For the accountant", icon: ArrowDownTrayIcon, needs: "reports" },
  { group: "Reports", path: "manager/orders", label: "All orders", icon: QueueListIcon, needs: "adjust" },
  { group: "Reports", path: "manager/sales", label: "Sales", icon: ChartBarIcon, needs: "adjust" },
  { group: "Setup", path: "owner/menu", label: "Menu", icon: BookOpenIcon, needs: "menu" },
  { group: "Setup", path: "owner/tables", label: "Table setup", icon: QrCodeIcon, needs: "tables" },
  { group: "Setup", path: "owner/delivery", label: "Delivery areas", icon: MapPinIcon, needs: "delivery" },
  { group: "Setup", path: "owner/payments", label: "Online payment", icon: CreditCardIcon, needs: "administer" },
  { group: "Setup", path: "owner/loyalty", label: "Loyalty points", icon: GiftIcon, needs: "administer" },
  { group: "Setup", path: "owner/outlets", label: "Outlets", icon: MapIcon, needs: "administer" },
  { group: "Setup", path: "owner/team", label: "Team", icon: UserGroupIcon, needs: "administer" },
  { group: "Setup", path: "owner/activity", label: "Activity", icon: ClockIcon, needs: "administer" },
  { group: "Setup", path: "owner/api", label: "API", icon: CodeBracketIcon, needs: "administer" },
  { group: "Setup", path: "owner/settings", label: "Settings", icon: Cog6ToothIcon, needs: "administer" },
  { group: "Account", path: "owner/subscription", label: "Subscription", icon: ReceiptPercentIcon, needs: "administer" },
  { group: "Account", path: "owner/support", label: "Help", icon: LifebuoyIcon, needs: "administer" },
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
        icon: l.icon,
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
      {can(role, "takeOrders") && <WaitingOrders tenantSlug={tenantSlug} outletId={outlet.id} />}
      <AccountNotices tenant={tenant} account={account} role={role} support={support} />
      {children}
    </DashboardShell>
  );
}
