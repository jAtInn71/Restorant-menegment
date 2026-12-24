import Link from "next/link";
import { LogoutButton } from "@/components/layout/logout-button";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { requirePermission } from "@/lib/tenant-context";

/** Where links to stock and recipes lead when the plan does not include materials. */
export default async function NotInPlanPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { account, role } = await requirePermission(tenantSlug, null);
  return (
    <main className="mx-auto w-full max-w-lg px-4 py-16">
      <EmptyState
        title="Not part of your plan"
        description={`Stock, purchases, recipes and waste are not in the ${account.plan.name} plan. What you entered before is kept.`}
        action={
          role === "owner" ? (
            <Link href={`/${tenantSlug}/owner/subscription`} className={buttonVariants("primary", "md")}>
              See the plans
            </Link>
          ) : (
            <LogoutButton />
          )
        }
      />
    </main>
  );
}
