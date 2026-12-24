"use client";

import { useActionState } from "react";
import { signupAction } from "@/app/(auth)/actions";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormActionState } from "@/lib/action-state";

const initialState: FormActionState = undefined;

export function SignupForm() {
  const [state, formAction] = useActionState(signupAction, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <FormField label="Name" htmlFor="displayName" error={state?.fieldErrors?.displayName}>
        <Input id="displayName" name="displayName" required autoComplete="name" />
      </FormField>
      <FormField label="Email" htmlFor="email" error={state?.fieldErrors?.email}>
        <Input id="email" name="email" type="email" required autoComplete="email" />
      </FormField>
      <FormField label="Password" htmlFor="password" error={state?.fieldErrors?.password}>
        <Input id="password" name="password" type="password" required autoComplete="new-password" />
      </FormField>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      <SubmitButton className="w-full">Sign up</SubmitButton>
    </form>
  );
}
