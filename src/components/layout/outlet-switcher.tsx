"use client";

import { useTransition } from "react";
import { Select } from "@/components/ui/select";

export function OutletSwitcher({
  action,
  outlets,
  current,
}: {
  action: (outletId: string) => Promise<void>;
  outlets: { id: string; name: string }[];
  current: string;
}) {
  const [pending, startTransition] = useTransition();
  return (
    <Select
      aria-label="Outlet"
      value={current}
      disabled={pending}
      onChange={(e) => {
        const outletId = e.target.value;
        startTransition(() => action(outletId));
      }}
      className="h-9"
    >
      {outlets.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </Select>
  );
}
