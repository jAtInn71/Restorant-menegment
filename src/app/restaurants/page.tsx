import Link from "next/link";
import { redirect } from "next/navigation";
import { LogoutButton } from "@/components/layout/logout-button";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getTenantsForUser } from "@/db/queries/memberships";
import { getPlatformSettings } from "@/db/queries/platform";
import { getOrganizationsForUser } from "@/db/queries/supplier-organizations";
import { auth } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/permissions";

/** Where everyone lands after logging in. */
export default async function RestaurantsPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const { user } = session;
  const [mine, companies, settings] = [
    await getTenantsForUser(user.id),
    await getOrganizationsForUser(user.id),
    await getPlatformSettings(),
  ];
  const contact = [settings.supportEmail, settings.supportPhone].filter(Boolean).join(" or ");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-10">
      <PageHeader
        title={`Welcome back${user.name ? `, ${user.name}` : ""}`}
        description="Your restaurants"
        actions={
          <>
            <LogoutButton />
            <Link href="/account" className={buttonVariants("outline", "md")}>
              Your account
            </Link>
            <Link href="/onboarding" className={buttonVariants("primary", "md")}>
              Add a restaurant
            </Link>
          </>
        }
      />
      {user.platformRole && (
        <Link href="/admin" className={buttonVariants("outline", "md", "self-start")}>
          Open the platform admin
        </Link>
      )}
      {mine.length === 0 && companies.length > 0 ? null : mine.length === 0 ? (
        <EmptyState title="No restaurants yet" description="Add your restaurant to start your free trial. If you were invited to a team, open the link in that mail." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {mine.map(({ tenant, role }) => (
            <Card key={tenant.id}>
              <CardHeader>
                <CardTitle>{tenant.name}</CardTitle>
              </CardHeader>
              {tenant.suspendedAt || tenant.closedAt ? (
                <CardContent className="flex flex-col gap-1 text-sm text-red-700">
                  <p className="font-medium">
                    {tenant.closedAt ? "Closed." : tenant.approval === "rejected" ? "Not approved." : "Switched off."}
                  </p>
                  {!tenant.closedAt && tenant.suspendReason && <p>{tenant.suspendReason}</p>}
                  {contact && <p className="text-slate-500">Questions? {contact}</p>}
                </CardContent>
              ) : (
                <CardContent className="flex items-center justify-between">
                  <span className="text-sm text-slate-500">{ROLE_LABELS[role]}</span>
                  <Link href={`/${tenant.slug}`} className={buttonVariants("outline", "sm")}>
                    Open
                  </Link>
                </CardContent>
              )}
            </Card>
          ))}
        </div>
      )}
      {companies.length > 0 ? (
        <section className="flex flex-col gap-4">
          <h2 className="text-sm font-semibold text-slate-900">Your supplier companies</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {companies.map(({ organization, role }) => (
              <Card key={organization.id}>
                <CardHeader>
                  <CardTitle>{organization.name}</CardTitle>
                </CardHeader>
                {organization.suspendedAt ? (
                  <CardContent className="flex flex-col gap-1 text-sm text-red-700">
                    <p className="font-medium">Switched off.</p>
                    <p>{organization.suspendReason}</p>
                    {contact && <p className="text-slate-500">Questions? {contact}</p>}
                  </CardContent>
                ) : (
                  <CardContent className="flex items-center justify-between">
                    <span className="text-sm text-slate-500">Supplier, {role}</span>
                    <Link href={`/supplier/${organization.id}`} className={buttonVariants("outline", "sm")}>
                      Open
                    </Link>
                  </CardContent>
                )}
              </Card>
            ))}
          </div>
        </section>
      ) : (
        <p className="text-sm text-slate-500">
          Do you sell to restaurants?{" "}
          <Link href="/supplier/new" className="font-medium text-accent hover:underline">
            Open a free supplier account
          </Link>
        </p>
      )}
    </div>
  );
}
