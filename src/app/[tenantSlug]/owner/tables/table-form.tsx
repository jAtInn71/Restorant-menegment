"use client";

import { useActionState } from "react";
import { submitWithoutReset } from "@/lib/submit-without-reset";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormActionState } from "@/lib/action-state";
import type { tables } from "@/db/schema";

const initialState: FormActionState = undefined;

export function TableForm({
  action,
  table,
}: {
  action: (prevState: FormActionState, formData: FormData) => Promise<FormActionState>;
  table?: typeof tables.$inferSelect;
}) {
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <form onSubmit={submitWithoutReset(formAction)} className="flex max-w-sm flex-col gap-4">
      <FormField label="Name" htmlFor="name" error={state?.fieldErrors?.name}>
        <Input id="name" name="name" defaultValue={table?.name} placeholder="T1" required />
      </FormField>
      <FormField label="Capacity" htmlFor="capacity" error={state?.fieldErrors?.capacity}>
        <Input
          id="capacity"
          name="capacity"
          type="number"
          min="1"
          max="50"
          defaultValue={table?.capacity ?? 4}
          required
        />
      </FormField>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      <SubmitButton pending={pending}>{table ? "Save changes" : "Add table"}</SubmitButton>
    </form>
  );
}
