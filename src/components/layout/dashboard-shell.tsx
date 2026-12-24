import type { ReactNode } from "react";
import { NavLink } from "@/components/layout/nav-link";

export interface DashboardNavItem {
  href: string;
  label: string;
  exact?: boolean;
}

export function DashboardShell({
  title,
  navItems,
  children,
}: {
  title: string;
  navItems: DashboardNavItem[];
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-7xl">
      <aside className="hidden w-56 shrink-0 border-r border-slate-200 bg-white px-3 py-6 sm:block">
        <p className="px-3 pb-4 text-sm font-semibold text-slate-900">{title}</p>
        <nav className="flex flex-col gap-1">
          {navItems.map((item) => (
            <NavLink key={item.href} href={item.href} exact={item.exact}>
              {item.label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-8">{children}</main>
    </div>
  );
}
