"use client";

import { deleteTableAction } from "@/app/[tenantSlug]/owner/tables/actions";
import { SubmitButton } from "@/components/ui/submit-button";

export function DeleteTableButton({ tenantSlug, tableId }: { tenantSlug: string; tableId: string }) {
  return (
    <form action={deleteTableAction.bind(null, tenantSlug, tableId)}>
      <SubmitButton variant="destructive" size="sm">
        Delete
      </SubmitButton>
    </form>
  );
}
