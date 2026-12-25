import Link from "next/link";
import type { ReactNode } from "react";
import { resendVerificationAction } from "@/app/(auth)/actions";
import { openSupplierAction } from "@/app/supplier/actions";
import { AutoRefresh } from "@/components/auto-refresh";
import { LogoutButton } from "@/components/layout/logout-button";
import { ActionForm } from "@/components/ui/action-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { mailMode } from "@/lib/mail";

export function StartCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-1 items-center justify-center bg-slate-50 px-4 py-10">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm text-slate-600">{children}</CardContent>
      </Card>
    </div>
  );
}

export function LoginChoice({ back }: { back: string }) {
  const callback = encodeURIComponent(back);
  return (
    <div className="flex flex-col gap-2">
      <Link href={`/signup?callbackUrl=${callback}`} className={buttonVariants("primary", "md")}>
        Create an account
      </Link>
      <Link href={`/login?callbackUrl=${callback}`} className={buttonVariants("outline", "md")}>
        I already have an account
      </Link>
    </div>
  );
}

/** What still has to happen before someone can open a company, or the form for it. */
export function OpenCompany({
  user,
  token,
  name,
}: {
  user: { email?: string | null; verified: boolean };
  token: string | null;
  /** What the restaurant calls this company. */
  name?: string;
}) {
  if (!user.email) {
    return (
      <>
        <p>You are logged in with a phone code, which is for guests. Log out and sign up with your email.</p>
        <LogoutButton className="self-start" />
      </>
    );
  }
  if (!user.verified) {
    return (
      <>
        <AutoRefresh />
        <p>
          First confirm your email. We sent a link to <strong>{user.email}</strong>. Open it, and this page continues by itself.
        </p>
        <ActionForm action={resendVerificationAction} submit="Send it again" variant="outline" size="sm" successMessage="Sent. Look in the spam folder too." />
        {mailMode() === "dev" && (
          <p>
            On your own computer no real mail is sent. Look in the{" "}
            <Link href="/dev/mail" className="font-medium text-accent">
              test mailbox
            </Link>
            .
          </p>
        )}
      </>
    );
  }
  return (
    <ActionForm action={openSupplierAction.bind(null, token)} submit={token ? "Open account and connect" : "Open supplier account"}>
      <FormField label="Company name" htmlFor="name">
        <Input id="name" name="name" defaultValue={name} required />
      </FormField>
      <FormField label="Email for orders" htmlFor="email">
        <Input id="email" name="email" type="email" defaultValue={user.email} required />
      </FormField>
      <FormField label="Phone (optional)" htmlFor="phone">
        <Input id="phone" name="phone" inputMode="tel" placeholder="9876543210" />
      </FormField>
    </ActionForm>
  );
}
