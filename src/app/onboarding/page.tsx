import Link from "next/link";
import { redirect } from "next/navigation";
import { resendVerificationAction } from "@/app/(auth)/actions";
import { NewRestaurantForm } from "@/app/onboarding/new-restaurant-form";
import { AutoRefresh } from "@/components/auto-refresh";
import { LogoutButton } from "@/components/layout/logout-button";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getPlatformSettings } from "@/db/queries/platform";
import { getPlans } from "@/db/queries/subscriptions";
import { auth } from "@/lib/auth";
import { formatCurrency } from "@/lib/format";
import { mailMode } from "@/lib/mail";

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  const [session, { plan: wanted }] = [await auth(), await searchParams];
  if (!session?.user) redirect("/login?callbackUrl=/onboarding");
  if (!session.user.email) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-10">
        <Card>
          <CardHeader>
            <CardTitle>You need an account with an email</CardTitle>
            <CardDescription>
              You are logged in with a phone code, which is for guests. To add a restaurant, log out and sign up with your email.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <LogoutButton />
          </CardContent>
        </Card>
      </div>
    );
  }
  const [plans, settings] = [await getPlans(true), await getPlatformSettings()];
  // A trial should show everything, so the biggest plan with a fixed price is offered first.
  const priced = plans.filter((p) => p.monthlyPrice !== null);
  const chosen = plans.find((p) => p.code === wanted) ?? priced.at(-1);

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-10">
      {session.user.verified ? (
        <Card>
          <CardHeader>
            <CardTitle>Your restaurant</CardTitle>
            <CardDescription>Free for {settings.trialDays} days. After this we guide you through the setup.</CardDescription>
          </CardHeader>
          <CardContent>
            <NewRestaurantForm
              chosen={chosen?.id}
              plans={plans.map((p) => ({
                id: p.id,
                label: p.monthlyPrice === null ? `${p.name} (price on request)` : `${p.name} (${formatCurrency(p.monthlyPrice)} a month after the trial)`,
              }))}
            />
          </CardContent>
        </Card>
      ) : (
        <Card>
          <AutoRefresh />
          <CardHeader>
            <CardTitle>Confirm your email</CardTitle>
            <CardDescription>
              We sent a link to {session.user.email}. Open it, and this page continues by itself.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm text-slate-600">
            <ActionForm
              action={resendVerificationAction}
              submit="Send it again"
              variant="outline"
              size="sm"
              successMessage="Sent. Look in the spam folder too."
            />
            {mailMode() === "dev" && (
              <p>
                On your own computer no real mail is sent. Look in the{" "}
                <Link href="/dev/mail" className="font-medium text-accent">
                  test mailbox
                </Link>
                .
              </p>
            )}
          </CardContent>
        </Card>
      )}
      <div className="flex justify-center">
        <LogoutButton />
      </div>
    </div>
  );
}
