"use client";

import { useActionState } from "react";
import { createKeyAction, type NewKeyState } from "@/app/[tenantSlug]/owner/api/actions";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

export function NewKey({ tenantSlug }: { tenantSlug: string }) {
  const [state, action, pending] = useActionState<NewKeyState, FormData>(createKeyAction.bind(null, tenantSlug), undefined);
  return (
    <form action={action} className="flex flex-col gap-3">
      <FormField label="Which program is it for?" htmlFor="name" error={state?.fieldErrors?.name}>
        <Input id="name" name="name" placeholder="Website" required maxLength={60} />
      </FormField>
      {state?.error && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? "Making..." : "Make a key"}
      </Button>
      {state?.key && (
        <div role="status" className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-medium">Copy this key now. It is shown only once.</p>
          <code className="mt-2 block break-all select-all rounded bg-white p-2 text-slate-900">{state.key}</code>
          <p className="mt-2">Whoever has it can read your sales. Never put it in a page that guests can open.</p>
        </div>
      )}
    </form>
  );
}
