import type { ReactNode } from "react";
import { LogoutButton } from "@/components/layout/logout-button";
import { NavLink } from "@/components/layout/nav-link";

export interface DashboardNavItem {
  href: string;
  label: string;
  exact?: boolean;
  /** Heading it sits under in the side menu. */
  group?: string;
}

export function DashboardShell({
  title,
  navItems,
  header,
  children,
}: {
  title: string;
  navItems: DashboardNavItem[];
  /** Shown under the title, e.g. which outlet is being worked at. */
  header?: ReactNode;
  children: ReactNode;
}) {
  const link = (item: DashboardNavItem) => (
    <NavLink key={item.href} href={item.href} exact={item.exact}>
      {item.label}
    </NavLink>
  );
  const groups = [...new Set(navItems.map((item) => item.group))];

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-7xl flex-col sm:flex-row">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 pt-3 sm:hidden print:hidden">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-sm font-semibold text-slate-900">{title}</p>
          <LogoutButton className="shrink-0" />
        </div>
        {header && <div className="pt-2">{header}</div>}
        <nav aria-label="Main" className="-mx-4 flex gap-1 overflow-x-auto px-4 py-2 whitespace-nowrap">
          {navItems.map(link)}
        </nav>
      </header>
      <aside className="hidden w-56 shrink-0 border-r border-slate-200 bg-white px-3 py-6 sm:block print:!hidden">
        <p className="px-3 pb-1 text-sm font-semibold text-slate-900">{title}</p>
        <div className="px-3 pb-4">{header}</div>
        <nav aria-label="Main" className="flex flex-col gap-1">
          {groups.map((group) => (
            <div key={group ?? ""} className="flex flex-col gap-1">
              {group && groups.length > 1 && (
                <p className="px-3 pt-3 text-xs font-semibold tracking-wide text-slate-400 uppercase">{group}</p>
              )}
              {navItems.filter((item) => item.group === group).map(link)}
            </div>
          ))}
        </nav>
        <LogoutButton className="mt-4 w-full justify-start" />
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-8 print:p-0">{children}</main>
    </div>
  );
}
