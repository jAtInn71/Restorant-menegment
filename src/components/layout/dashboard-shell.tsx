import type { ComponentType, CSSProperties, ReactNode, SVGProps } from "react";
import { ChefHat } from "@/components/layout/chef-hat";
import { LogoutButton } from "@/components/layout/logout-button";
import { NavLink } from "@/components/layout/nav-link";
import { DEFAULT_BRAND_COLOR } from "@/lib/utils";

export interface DashboardNavItem {
  href: string;
  label: string;
  exact?: boolean;
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
  /** Heading it sits under in the side menu. */
  group?: string;
}

// Work screens always look the same. A restaurant's own colour is for its guests.
const WORK_COLOURS = { "--tenant-accent": DEFAULT_BRAND_COLOR, "--tenant-accent-foreground": "#ffffff" } as CSSProperties;

export function DashboardShell({
  title,
  navItems,
  header,
  search,
  user,
  sideCard,
  children,
}: {
  title: string;
  navItems: DashboardNavItem[];
  /** E.g. which outlet is being worked at. */
  header?: ReactNode;
  /** Shown at the top left on wide screens. */
  search?: ReactNode;
  user?: { name: string; role: string };
  /** A short message at the end of the side menu. */
  sideCard?: ReactNode;
  children: ReactNode;
}) {
  const link = (item: DashboardNavItem) => (
    <NavLink key={item.href} href={item.href} exact={item.exact}>
      {item.icon && <item.icon aria-hidden="true" className="h-5 w-5 shrink-0" />}
      {item.label}
    </NavLink>
  );
  const groups = [...new Set(navItems.map((item) => item.group))];
  const logout = (className: string) => <LogoutButton className={`text-white/80 hover:bg-white/10 hover:text-white ${className}`} />;

  return (
    <div style={WORK_COLOURS} className="flex min-h-screen w-full flex-col sm:flex-row">
      <header className="sticky top-0 z-10 bg-pine px-4 pt-3 text-white sm:hidden print:hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <ChefHat className="h-7 w-7 shrink-0 text-marigold" />
            <p className="truncate text-sm font-semibold">{title}</p>
          </div>
          {logout("shrink-0")}
        </div>
        {header && <div className="pt-2">{header}</div>}
        <nav aria-label="Main" className="-mx-4 flex gap-1 overflow-x-auto px-4 py-2 whitespace-nowrap">
          {navItems.map(link)}
        </nav>
      </header>
      <aside className="hidden w-60 shrink-0 flex-col bg-gradient-to-b from-pine to-[#0b1713] text-white sm:sticky sm:top-0 sm:flex sm:h-screen print:!hidden">
        <div className="flex items-center gap-2.5 px-5 pt-6 pb-4">
          <ChefHat className="h-8 w-8 shrink-0 text-marigold" />
          <p className="min-w-0 text-lg leading-tight font-semibold break-words">{title}</p>
        </div>
        <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 pb-4 [scrollbar-color:rgb(255_255_255/0.2)_transparent] [scrollbar-width:thin]">
          {groups.map((group) => (
            <div key={group ?? ""} className="flex flex-col gap-0.5">
              {group && groups.length > 1 && <p className="px-3 pt-4 pb-1 text-xs font-medium text-white/55">{group}</p>}
              {navItems.filter((item) => item.group === group).map(link)}
            </div>
          ))}
          {sideCard && <div className="mt-5 px-1">{sideCard}</div>}
        </nav>
        <div className="flex items-center gap-2.5 border-t border-white/10 px-4 py-3">
          {user && (
            <>
              <Initial name={user.name} />
              <p className="min-w-0 flex-1 text-sm leading-tight">
                <span className="block truncate font-medium">{user.name}</span>
                <span className="block truncate text-xs text-white/60">{user.role}</span>
              </p>
            </>
          )}
          {logout("shrink-0 px-2")}
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-4 lg:px-8 print:p-0">
        <div className="mx-auto w-full max-w-[90rem]">
          {(search || header) && (
            <div className="mb-5 hidden items-center justify-between gap-4 sm:flex print:hidden">
              {search ?? <span />}
              {header && <div className="flex shrink-0 items-center">{header}</div>}
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}

function Initial({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-marigold font-semibold text-pine">
      {name.charAt(0).toUpperCase()}
    </span>
  );
}
