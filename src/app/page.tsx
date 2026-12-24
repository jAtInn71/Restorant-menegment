import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getTenantsForUser } from "@/db/queries/memberships";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

export default async function HomePage() {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const memberships = await getTenantsForUser(session.user.id);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-10">
      <PageHeader
        title={`Welcome back${session.user.name ? `, ${session.user.name}` : ""}`}
        description="Your restaurants"
        actions={
          <Link href="/onboarding" className={buttonVariants("primary", "md")}>
            Create a restaurant
          </Link>
        }
      />

      {session.user.platformRole === "admin" && (
        <Card>
          <CardHeader>
            <CardTitle>Platform admin</CardTitle>
          </CardHeader>
          <CardContent>
            <Link href="/admin" className={buttonVariants("outline", "sm")}>
              Go to admin dashboard
            </Link>
          </CardContent>
        </Card>
      )}

      {memberships.length === 0 ? (
        <EmptyState
          title="No restaurants yet"
          description="Create your first restaurant to start managing menu and orders."
          action={
            <Link href="/onboarding" className={buttonVariants("primary", "md")}>
              Create a restaurant
            </Link>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {memberships.map(({ tenant, role }) => (
            <Card key={tenant.id}>
              <CardHeader>
                <CardTitle>{tenant.name}</CardTitle>
              </CardHeader>
              <CardContent className="flex items-center justify-between">
                <span className="text-sm capitalize text-slate-500">{role}</span>
                <Link
                  href={`/${tenant.slug}/${role === "customer" ? "menu" : role}`}
                  className={buttonVariants("outline", "sm")}
                >
                  Open
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
