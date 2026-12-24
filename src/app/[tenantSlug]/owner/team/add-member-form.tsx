"use client";

import { useActionState } from "react";
import { addMember } from "@/app/[tenantSlug]/owner/team/actions";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormActionState } from "@/lib/action-state";

const initialState: FormActionState = undefined;

export function AddMemberForm({ tenantSlug }: { tenantSlug: string }) {
  const boundAction = addMember.bind(null, tenantSlug);
  const [state, formAction] = useActionState(boundAction, initialState);

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3">
      <div className="min-w-[200px] flex-1">
        <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-700">
          Email
        </label>
        <Input id="email" name="email" type="email" placeholder="teammate@example.com" required />
      </div>
      <div>
        <label htmlFor="role" className="mb-1.5 block text-sm font-medium text-slate-700">
          Role
        </label>
        <select
          id="role"
          name="role"
          defaultValue="manager"
          className="h-10 rounded-[var(--radius-md)] border border-slate-300 bg-white px-3 text-sm"
        >
          <option value="manager">Manager</option>
          <option value="owner">Owner</option>
        </select>
      </div>
      <SubmitButton>Add</SubmitButton>
      {state?.error && <p className="w-full text-sm text-red-600">{state.error}</p>}
    </form>
  );
}
