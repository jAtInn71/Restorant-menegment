import type { ComponentType, ReactNode, SVGProps } from "react";
import { LogoutButton } from "@/components/layout/logout-button";
import { NavLink } from "@/components/layout/nav-link";

export interface DashboardNavItem {
  href: string;
  label: string;
  exact?: boolean;
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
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
      {item.icon && <item.icon aria-hidden="true" className="h-5 w-5 shrink-0 opacity-80" />}
      {item.label}
    </NavLink>
  );
  const groups = [...new Set(navItems.map((item) => item.group))];

  const mark = (
    <span
      aria-hidden="true"
      className="font-display flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-accent font-semibold text-accent-foreground"
    >
      {title.charAt(0).toUpperCase()}
    </span>
  );

  return (
    <div className="flex min-h-screen w-full flex-col sm:flex-row">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 pt-3 sm:hidden print:hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {mark}
            <p className="truncate text-sm font-semibold text-slate-900">{title}</p>
          </div>
          <LogoutButton className="shrink-0" />
        </div>
        {header && <div className="pt-2">{header}</div>}
        <nav aria-label="Main" className="-mx-4 flex gap-1 overflow-x-auto px-4 py-2 whitespace-nowrap">
          {navItems.map(link)}
        </nav>
      </header>
      <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white px-3 py-5 sm:sticky sm:top-0 sm:block sm:h-screen sm:overflow-y-auto print:!hidden">
        <div className="flex items-center gap-2.5 px-2 pb-3">
          {mark}
          <p className="min-w-0 text-sm leading-tight font-semibold break-words text-slate-900">{title}</p>
        </div>
        <div className="px-2 pb-3">{header}</div>
        <nav aria-label="Main" className="flex flex-col gap-1">
          {groups.map((group) => (
            <div key={group ?? ""} className="flex flex-col gap-1">
              {group && groups.length > 1 && (
                <p className="px-3 pt-3 text-xs font-medium text-slate-500">{group}</p>
              )}
              {navItems.filter((item) => item.group === group).map(link)}
            </div>
          ))}
        </nav>
        <LogoutButton className="mt-4 w-full justify-start" />
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-8 sm:py-8 print:p-0">
        <div className="mx-auto w-full max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
