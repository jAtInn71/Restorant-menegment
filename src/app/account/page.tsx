import Link from "next/link";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { changePasswordAction, disableTwoStepAction, logoutEverywhereAction } from "@/app/account/actions";
import { TwoStepForm } from "@/app/account/two-step-form";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DetailsPanel } from "@/components/ui/details-panel";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { getPlatformSettings } from "@/db/queries/platform";
import { getUser, startTwoStep } from "@/db/queries/users";
import { auth } from "@/lib/auth";
import { totpUri } from "@/lib/two-step";

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ setup?: string }> }) {
  const [session, { setup }] = [await auth(), await searchParams];
  const user = session?.user && (await getUser(session.user.id));
  if (!user) redirect("/login?callbackUrl=/account");
  const staffWithoutTwoStep = !!user.platformRole && !user.totpEnabledAt;
  // Guests who log in with a phone code have no password to protect or change.
  const settingUp = !!user.passwordHash && !user.totpEnabledAt && (setup === "two-step" || staffWithoutTwoStep);
  let qr = "";
  let secret = "";
  if (settingUp) {
    ({ secret } = await startTwoStep(user.id));
    qr = await QRCode.toString(totpUri(secret, user.email ?? "", (await getPlatformSettings()).productName), { type: "svg", margin: 0 });
  }

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-10">
      <PageHeader
        title="Your account"
        description={user.email ?? user.phone ?? undefined}
        actions={
          <Link href={user.platformRole && !staffWithoutTwoStep ? "/admin" : "/restaurants"} className="text-sm font-medium text-accent">
            Back
          </Link>
        }
      />
      {user.passwordHash && (<>
      <Card>
        <CardHeader>
          <CardTitle>Two-step login</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm text-slate-600">
          {user.totpEnabledAt ? (
            <>
              <p>
                On. When you log in we also ask for a code from your phone. Recovery codes left: {user.recoveryCodes.length}.
              </p>
              {!user.platformRole && (
                <DetailsPanel label="Switch off">
                  <ActionForm action={disableTwoStepAction} submit="Switch off" variant="destructive" size="sm">
                    <FormField label="Code from your app, or a recovery code" htmlFor="off-code">
                      <Input id="off-code" name="code" required autoComplete="one-time-code" className="w-48" />
                    </FormField>
                  </ActionForm>
                </DetailsPanel>
              )}
            </>
          ) : settingUp ? (
            <>
              {staffWithoutTwoStep && (
                <p className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-amber-900">
                  You can see every restaurant, so this is needed before you can open the admin screens.
                </p>
              )}
              <TwoStepForm qr={qr} secret={secret} />
            </>
          ) : (
            <>
              <p>Off. With it, a stolen password alone is not enough to get into your restaurant. We recommend it for owners.</p>
              <Link href="/account?setup=two-step" className="font-medium text-accent">
                Switch on
              </Link>
            </>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Change password</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm action={changePasswordAction} submit="Change password">
            <FormField label="Current password" htmlFor="current">
              <Input id="current" name="current" type="password" required autoComplete="current-password" />
            </FormField>
            <FormField label="New password" htmlFor="next">
              <Input id="next" name="next" type="password" required autoComplete="new-password" />
              <p className="mt-1 text-xs text-slate-500">At least 10 characters. You then log in again on every device.</p>
            </FormField>
          </ActionForm>
        </CardContent>
      </Card>
      </>)}
      <Card>
        <CardHeader>
          <CardTitle>Lost a device?</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={logoutEverywhereAction}>
            <SubmitButton variant="outline">Log out on every device</SubmitButton>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
