"use client";

import { toggleTenantActive } from "@/app/admin/tenants/actions";
import { SubmitButton } from "@/components/ui/submit-button";

export function ToggleActiveButton({ tenantId, isActive }: { tenantId: string; isActive: boolean }) {
  return (
    <form action={toggleTenantActive.bind(null, tenantId, !isActive)}>
      <SubmitButton variant={isActive ? "destructive" : "outline"} size="sm">
        {isActive ? "Deactivate" : "Activate"}
      </SubmitButton>
    </form>
  );
}
