"use client";

import { useState } from "react";
import { FormField } from "@/components/ui/form-field";
import { Select } from "@/components/ui/select";
import { reachesAllOutlets, ROLE_LABELS, STAFF_ROLES, type StaffRole } from "@/lib/permissions";

const ROLE_HELP: Record<StaffRole, string> = {
  owner: "Everything, at every outlet.",
  manager: "Runs an outlet: orders, voids, refunds, menu, tables, stock and reports.",
  cashier: "Takes orders, makes bills, takes payments and runs the cash shift.",
  waiter: "Takes orders and serves. Sees the kitchen screen.",
  kitchen: "Kitchen screen, and writes down wasted food.",
  storekeeper: "Materials, suppliers, purchases, waste and stock counts. A manager approves orders and counts.",
  accountant: "Day, stock and purchase reports for every outlet. Cannot change anything.",
  driver: "Sees only the deliveries given to them, with address and phone number.",
};

export function AccessFields({
  idPrefix,
  outlets,
  role: initialRole = "waiter",
  outletIds,
}: {
  idPrefix: string;
  outlets: { id: string; name: string }[];
  role?: StaffRole;
  outletIds?: string[];
}) {
  const [role, setRole] = useState<StaffRole>(initialRole);
  return (
    <>
      <FormField label="Role" htmlFor={`${idPrefix}-role`}>
        <Select id={`${idPrefix}-role`} name="role" value={role} onChange={(e) => setRole(e.target.value as StaffRole)}>
          {STAFF_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </Select>
        <p className="mt-1 text-xs text-slate-500">{ROLE_HELP[role]}</p>
      </FormField>
      {!reachesAllOutlets(role) && (
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-slate-700">Works at</legend>
          {outlets.map((o) => (
            <label key={o.id} className="flex items-center gap-2 py-1 text-sm text-slate-700">
              <input
                type="checkbox"
                name="outletIds"
                value={o.id}
                defaultChecked={outletIds?.includes(o.id) ?? outlets.length === 1}
              />
              {o.name}
            </label>
          ))}
        </fieldset>
      )}
    </>
  );
}
