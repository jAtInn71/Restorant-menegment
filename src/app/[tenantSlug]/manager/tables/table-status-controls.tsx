"use client";

import { setTableStatus } from "@/app/[tenantSlug]/manager/tables/actions";
import { SubmitButton } from "@/components/ui/submit-button";

const STATUSES = ["available", "occupied", "reserved", "cleaning"] as const;

export function TableStatusControls({
  tenantSlug,
  tableId,
  status,
}: {
  tenantSlug: string;
  tableId: string;
  status: string;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {STATUSES.filter((s) => s !== status).map((s) => (
        <form key={s} action={setTableStatus.bind(null, tenantSlug, tableId, s)}>
          <SubmitButton variant="outline" size="sm" className="capitalize">
            Mark {s}
          </SubmitButton>
        </form>
      ))}
    </div>
  );
}
