import { redirect } from "next/navigation";
import { isStaffRole, staffHome } from "@/lib/permissions";
import { getTenantContext } from "@/lib/tenant-context";

export default async function TenantRootPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const { role } = await getTenantContext(tenantSlug);
  redirect(isStaffRole(role) ? staffHome(tenantSlug, role) : `/${tenantSlug}/menu`);
}
