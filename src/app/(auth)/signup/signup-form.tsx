"use client";

import { useActionState } from "react";
import { signupAction } from "@/app/(auth)/actions";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { submitWithoutReset } from "@/lib/submit-without-reset";
import type { FormActionState } from "@/lib/action-state";

const initialState: FormActionState = undefined;

export function SignupForm({ callbackUrl }: { callbackUrl?: string }) {
  const [state, formAction, pending] = useActionState(signupAction, initialState);

  return (
    <form onSubmit={submitWithoutReset(formAction)} className="flex flex-col gap-4">
      <input type="hidden" name="callbackUrl" value={callbackUrl ?? ""} />
      <FormField label="Name" htmlFor="displayName" error={state?.fieldErrors?.displayName}>
        <Input id="displayName" name="displayName" required autoComplete="name" />
      </FormField>
      <FormField label="Email" htmlFor="email" error={state?.fieldErrors?.email}>
        <Input id="email" name="email" type="email" required autoComplete="email" />
      </FormField>
      <FormField label="Password" htmlFor="password" error={state?.fieldErrors?.password}>
        <Input id="password" name="password" type="password" required autoComplete="new-password" />
        <p className="mt-1 text-xs text-slate-500">At least 10 characters. A few words together work well.</p>
      </FormField>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      <SubmitButton pending={pending} className="w-full">Sign up</SubmitButton>
    </form>
  );
}
