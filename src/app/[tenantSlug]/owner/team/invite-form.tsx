"use client";

import { useActionState, useState } from "react";
import { AccessFields } from "@/app/[tenantSlug]/owner/team/access-fields";
import { inviteMember } from "@/app/[tenantSlug]/owner/team/actions";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { FieldError, Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { submitWithoutReset } from "@/lib/submit-without-reset";

export function InviteForm({ tenantSlug, outlets }: { tenantSlug: string; outlets: { id: string; name: string }[] }) {
  const [state, formAction, pending] = useActionState(inviteMember.bind(null, tenantSlug), undefined);
  const [copied, setCopied] = useState<string>();
  // Only ever set after a submit, so the address bar is always available here.
  const link = state?.path && `${window.location.origin}${state.path}`;

  return (
    <form onSubmit={submitWithoutReset(formAction)} className="flex flex-col gap-3">
      <FormField label="Email" htmlFor="invite-email" error={state?.fieldErrors?.email}>
        <Input id="invite-email" name="email" type="email" placeholder="teammate@example.com" required />
      </FormField>
      <AccessFields idPrefix="invite" outlets={outlets} />
      <FieldError>{state?.fieldErrors?.outletIds ?? state?.error}</FieldError>
      <SubmitButton pending={pending} className="self-start">
        Send invitation
      </SubmitButton>
      {link && (
        <div role="status" className="flex flex-col gap-2 rounded-[var(--radius-md)] bg-emerald-50 p-3 text-sm">
          <p className="text-emerald-900">
            We mailed this link to {state.email}. You can also send it yourself. It works once, for 7 days, and is shown
            only now.
          </p>
          <Input readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />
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
