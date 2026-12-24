import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { DashboardShell } from "@/components/layout/dashboard-shell";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await auth();
  if (!session?.user) redirect("/login?callbackUrl=/admin");
  if (session.user.platformRole !== "admin") redirect("/");

  return (
    <DashboardShell
      title="Platform admin"
      navItems={[
        { href: "/admin", label: "Dashboard", exact: true },
        { href: "/admin/tenants", label: "Restaurants" },
      ]}
    >
      {children}
    </DashboardShell>
  );
}
