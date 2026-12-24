import type { ReactNode } from "react";
import { StaffShell } from "@/components/layout/staff-shell";

export default async function ManagerLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  return <StaffShell tenantSlug={tenantSlug}>{children}</StaffShell>;
}
