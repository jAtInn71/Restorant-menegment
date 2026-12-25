"use client";

import { useActionState, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import type { LinkState } from "@/lib/action-state";
import { submitWithoutReset } from "@/lib/submit-without-reset";

/** Makes a one-time link, shows it once and helps to copy it. */
export function LinkForm({
  action,
  submit,
  hint,
  children,
}: {
  action: (prev: LinkState, formData: FormData) => Promise<LinkState>;
  submit: string;
  hint: string;
  children?: ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [copied, setCopied] = useState<string>();
  // Only ever set after a submit, so the address bar is always available here.
  const link = state?.path && `${window.location.origin}${state.path}`;
  const errors = [state?.error, ...Object.values(state?.fieldErrors ?? {})].filter(Boolean);
  return (
    <form onSubmit={submitWithoutReset(formAction)} className="flex flex-col gap-3">
      {children}
      {errors.length > 0 && <FieldError>{errors.join(". ")}</FieldError>}
      <SubmitButton pending={pending} className="self-start">
        {submit}
      </SubmitButton>
      {link && (
        <div role="status" className="flex flex-col gap-2 rounded-[var(--radius-md)] bg-emerald-50 p-3 text-sm">
          <p className="text-emerald-900">{hint}</p>
          <Input readOnly value={link} aria-label="Link" onFocus={(e) => e.target.select()} />
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="self-start"
            onClick={() =>
              // Browsers block copying on plain-http addresses; the link can still be selected by hand.
              navigator.clipboard?.writeText(link).then(
                () => setCopied(link),
                () => {},
              )
            }
          >
            {copied === link ? "Copied" : "Copy link"}
          </Button>
        </div>
      )}
    </form>
  );
}
