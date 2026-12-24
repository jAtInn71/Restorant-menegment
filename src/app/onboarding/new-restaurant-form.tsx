"use client";

import { useActionState } from "react";
import { createTenantAction } from "@/app/onboarding/actions";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormActionState } from "@/lib/action-state";

const initialState: FormActionState = undefined;

export function NewRestaurantForm() {
  const [state, formAction] = useActionState(createTenantAction, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <FormField label="Restaurant name" htmlFor="name" error={state?.fieldErrors?.name}>
        <Input id="name" name="name" required />
      </FormField>
      <FormField label="URL slug" htmlFor="slug" error={state?.fieldErrors?.slug}>
        <Input id="slug" name="slug" placeholder="my-restaurant" required />
      </FormField>
      <FormField label="Address (optional)" htmlFor="address" error={state?.fieldErrors?.address}>
        <Input id="address" name="address" />
      </FormField>
      <FormField label="Phone (optional)" htmlFor="phone" error={state?.fieldErrors?.phone}>
        <Input id="phone" name="phone" />
      </FormField>
      <FormField label="Brand color" htmlFor="brandColor" error={state?.fieldErrors?.brandColor}>
        <Input id="brandColor" name="brandColor" type="color" defaultValue="#4f46e5" className="h-10 w-16 p-1" />
      </FormField>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      <SubmitButton className="w-full">Create restaurant</SubmitButton>
    </form>
  );
}
