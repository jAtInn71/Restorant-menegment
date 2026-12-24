"use client";

import Link from "next/link";
import { useActionState } from "react";
import { loginAction, type LoginState } from "@/app/(auth)/actions";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { submitWithoutReset } from "@/lib/submit-without-reset";

export function LoginForm({ callbackUrl }: { callbackUrl?: string }) {
  const [state, formAction, pending] = useActionState<LoginState, FormData>(loginAction, undefined);

  return (
    <form onSubmit={submitWithoutReset(formAction)} className="flex flex-col gap-4">
      <input type="hidden" name="callbackUrl" value={callbackUrl ?? ""} />
      {/* Stays in place for the second step, because both steps are checked together. */}
      <div className={state?.needsCode ? "hidden" : "contents"}>
        <FormField label="Email" htmlFor="email" error={state?.fieldErrors?.email}>
          <Input id="email" name="email" type="email" required autoComplete="email" />
        </FormField>
        <FormField label="Password" htmlFor="password" error={state?.fieldErrors?.password}>
          <Input id="password" name="password" type="password" required autoComplete="current-password" />
        </FormField>
      </div>
      {state?.needsCode && (
        <FormField label="6-digit code from your authenticator app" htmlFor="code">
          <Input id="code" name="code" required autoFocus autoComplete="one-time-code" inputMode="text" maxLength={11} />
          <p className="mt-1 text-xs text-slate-500">Phone lost? Type one of your recovery codes instead.</p>
        </FormField>
      )}
      {state?.error && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}
      <SubmitButton pending={pending} className="w-full">
        Log in
      </SubmitButton>
      <Link href="/forgot-password" className="text-center text-sm font-medium text-accent">
        Forgot your password?
      </Link>
    </form>
  );
}
