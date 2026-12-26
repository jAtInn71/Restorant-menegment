"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A link in the dark side menu. */
export function NavLink({ href, children, exact = false }: { href: string; children: ReactNode; exact?: boolean }) {
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-3 rounded-[var(--radius-md)] px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-marigold",
        active ? "bg-gradient-to-r from-[#1f5440] to-[#17382c] text-white [&_svg]:text-marigold" : "text-white/75 hover:bg-white/10 hover:text-white",
      )}
    >
      {children}
    </Link>
  );
}
