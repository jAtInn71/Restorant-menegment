"use client";

import { tableLabel } from "@/lib/order-label";
import { useState } from "react";
import { OrderPad } from "@/app/[tenantSlug]/staff/order-pad";
import { FormField } from "@/components/ui/form-field";
import { Select } from "@/components/ui/select";
import type { MenuItemWithOptions } from "@/db/queries/menu";

export function OfflinePad({
  tenantSlug,
  outletId,
  tables,
  ...menu
}: {
  tenantSlug: string;
  outletId: string;
  currency: string;
  categories: { id: string; name: string }[];
  items: MenuItemWithOptions[];
  tables: { id: string; name: string }[];
}) {
  const [tableId, setTableId] = useState("");
  const table = tables.find((t) => t.id === tableId);
  return (
    <>
      <FormField label="For" htmlFor="tableId">
        <Select id="tableId" value={tableId} onChange={(e) => setTableId(e.target.value)} className="sm:max-w-xs">
          <option value="">Takeaway</option>
          {tables.map((t) => (
            <option key={t.id} value={t.id}>
              {tableLabel(t.name)}
            </option>
          ))}
        </Select>
      </FormField>
      {table && <p className="-mt-3 text-sm text-slate-500">If this table already has an open order, the dishes are added to it.</p>}
      <OrderPad
        // Dishes picked for one table must not end up on another.
        key={tableId}
        {...menu}
        ask={table ? "guests" : "takeaway"}
        orderBase={`/${tenantSlug}/staff/orders`}
        waiting={{
          tenantSlug,
          outletId,
          label: table ? tableLabel(table.name) : "Takeaway",
          order: { orderType: table ? "dine_in" : "takeaway", tableId: table?.id },
        }}
      />
    </>
  );
}
