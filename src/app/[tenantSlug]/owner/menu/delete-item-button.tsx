"use client";

import { deleteItem } from "@/app/[tenantSlug]/owner/menu/actions";
import { SubmitButton } from "@/components/ui/submit-button";

export function DeleteItemButton({ tenantSlug, itemId }: { tenantSlug: string; itemId: string }) {
  return (
    <form action={deleteItem.bind(null, tenantSlug, itemId)}>
      <SubmitButton variant="destructive" size="sm">
        Delete
      </SubmitButton>
    </form>
  );
}
