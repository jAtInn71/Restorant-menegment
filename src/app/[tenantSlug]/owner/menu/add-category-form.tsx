"use client";

import { useActionState } from "react";
import { addCategory } from "@/app/[tenantSlug]/owner/menu/actions";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormActionState } from "@/lib/action-state";

const initialState: FormActionState = undefined;

export function AddCategoryForm({ tenantSlug }: { tenantSlug: string }) {
  const boundAction = addCategory.bind(null, tenantSlug);
  const [state, formAction] = useActionState(boundAction, initialState);

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      <div className="max-w-xs flex-1">
        <label htmlFor="categoryName" className="mb-1.5 block text-sm font-medium text-slate-700">
          New category
        </label>
        <Input id="categoryName" name="categoryName" placeholder="e.g. Starters" />
      </div>
      <SubmitButton variant="outline" size="md">
        Add category
      </SubmitButton>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
    </form>
  );
}
