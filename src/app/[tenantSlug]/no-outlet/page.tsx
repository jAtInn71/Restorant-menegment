import { redirect } from "next/navigation";
import { LogoutButton } from "@/components/layout/logout-button";
import { EmptyState } from "@/components/ui/empty-state";
import { getStaffOutlets } from "@/db/queries/outlets";
import { isStaffRole, staffHome } from "@/lib/permissions";
import { getTenantContext } from "@/lib/tenant-context";

/** Where staff land when they are not assigned to any active outlet. */
export default async function NoOutletPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, role, userId } = await getTenantContext(tenantSlug);
  if (!tenant || !userId || !isStaffRole(role)) redirect(`/${tenantSlug}/menu`);
  const outlets = await getStaffOutlets(tenant.id, userId, role);
  if (outlets.length > 0) redirect(staffHome(tenantSlug, role));

  return (
    <main className="mx-auto w-full max-w-lg px-4 py-16">
      <EmptyState
        title="No outlet assigned"
        description={`You are on the team at ${tenant.name}, but not at any open outlet. Ask the owner to add you to one.`}
        action={<LogoutButton />}
      />
    </main>
  );
}
