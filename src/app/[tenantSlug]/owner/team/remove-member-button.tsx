"use client";

import { removeMember } from "@/app/[tenantSlug]/owner/team/actions";
import { SubmitButton } from "@/components/ui/submit-button";

export function RemoveMemberButton({ tenantSlug, userId }: { tenantSlug: string; userId: string }) {
  return (
    <form action={removeMember.bind(null, tenantSlug, userId)}>
      <SubmitButton variant="ghost" size="sm">
        Remove
      </SubmitButton>
    </form>
  );
}
