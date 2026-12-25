"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { MaterialUnits } from "@/db/queries/materials";
import { formatCurrency } from "@/lib/format";
import { lineAmount, STOCK_UNITS } from "@/lib/stock";

const FIELDS = {
  quantity: { label: "Quantity", inputMode: "decimal" },
  price: { label: "Price", inputMode: "decimal" },
  rejectedQuantity: { label: "Rejected", inputMode: "decimal" },
  batch: { label: "Batch", inputMode: "text" },
  expiresOn: { label: "Expires on", inputMode: undefined },
} as const;
type FieldName = keyof typeof FIELDS;
export type MaterialRow = { materialId: string; unit: string } & Partial<Record<FieldName, string>>;
export type SupplierPrice = { supplierId: string; materialId: string; unit: string; unitSize: string; price: string };

/** Editable rows of materials, submitted together as JSON in one field. */
export function MaterialRows({
  name,
  materials,
  fields,
  initial = [],
  builtInUnits,
  fixed,
  addLabel = "Add a material",
  suggest,
  currency,
  labels,
}: {
  name: string;
  materials: MaterialUnits[];
  fields: FieldName[];
  initial?: MaterialRow[];
  /** Recipes are written in kg or g, never in bags. */
  builtInUnits?: boolean;
  /** The rows are given, e.g. by a purchase order; only the amounts can be typed. */
  fixed?: boolean;
  addLabel?: string;
  /** Unit and price to start with when a material is chosen. */
  suggest?: (materialId: string) => { unit: string; price: string } | undefined;
  /** Shows a total of quantity × price. */
  currency?: string;
  labels?: Partial<Record<FieldName, string>>;
}) {
  const [rows, setRows] = useState(() =>
    (initial.length > 0 || fixed ? initial : [{ materialId: "", unit: "" }]).map((row, key) => ({ key, row })),
  );
  const [nextKey, setNextKey] = useState(rows.length);
  const edit = (key: number, change: Partial<MaterialRow>) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, row: { ...r.row, ...change } } : r)));
  const unitsOf = (materialId: string) => {
    const units = materials.find((m) => m.id === materialId)?.units ?? [];
    return builtInUnits ? units.filter((u) => (STOCK_UNITS as readonly string[]).includes(u.name)) : units;
  };
  const choose = (key: number, materialId: string) => {
    const units = unitsOf(materialId);
    const start = suggest?.(materialId);
    edit(key, {
      materialId,
      unit: start?.unit ?? (builtInUnits ? (units.find((u) => u.name === "g" || u.name === "ml") ?? units[0])?.name : units[0]?.name) ?? "",
      ...(start && { price: start.price }),
    });
  };
  // A row nobody touched does not count. Otherwise empty amounts are sent as they are, so the server can say what is missing.
  const values = rows.filter(({ row }) => row.materialId || fields.some((f) => row[f])).map(({ row }) => ({
    materialId: row.materialId,
    unit: row.unit,
    ...Object.fromEntries(fields.map((f) => [f, row[f] ?? ""])),
  }));
  const total = rows.reduce((sum, { row }) => sum + (lineAmount(row.quantity || 0, row.price || 0) || 0), 0);

  return (
    <div className="flex flex-col gap-3">
      <input type="hidden" name={name} value={JSON.stringify(values)} />
      {rows.map(({ key, row }) => {
        const material = materials.find((m) => m.id === row.materialId);
        const units = unitsOf(row.materialId);
        const unit = units.find((u) => u.name === row.unit);
        return (
          <div
            key={key}
            role="group"
            aria-label={material?.name ?? "New row"}
            className="grid grid-cols-2 items-end gap-2 border-b border-slate-100 pb-3 sm:flex"
          >
            <Labelled label="Material" className="col-span-2 sm:min-w-40 sm:flex-1">
              {fixed ? (
                <span className="flex h-10 items-center text-sm font-medium text-slate-900">{material?.name}</span>
              ) : (
                <Select value={row.materialId} onChange={(e) => choose(key, e.target.value)}>
                  <option value="">Choose…</option>
                  {materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </Select>
              )}
            </Labelled>
            {fields.includes("quantity") && (
              <TextField field="quantity" labels={labels} row={row} onChange={(change) => edit(key, change)} />
            )}
            <Labelled label="Unit" className="sm:w-28">
              {fixed ? (
                <span className="flex h-10 items-center text-sm">{row.unit}</span>
              ) : (
                <Select value={row.unit} onChange={(e) => edit(key, { unit: e.target.value })}>
                  {!row.unit && <option value="">–</option>}
                  {units.map((u) => (
                    <option key={u.name} value={u.name}>
                      {u.name}
                      {material && u.name !== material.unit && u.size >= 1 ? ` (${u.size} ${material.unit})` : ""}
                    </option>
                  ))}
                </Select>
              )}
            </Labelled>
            {fields
              .filter((f) => f !== "quantity")
              .map((f) => (
                <TextField
                  key={f}
                  field={f}
                  labels={f === "price" && unit ? { price: `Price per ${unit.name}` } : labels}
                  row={row}
                  onChange={(change) => edit(key, change)}
                />
              ))}
            {!fixed && (
              <Button
                type="button"
                variant="ghost"
                aria-label={`Remove ${material?.name ?? "row"}`}
                onClick={() => setRows((prev) => prev.filter((r) => r.key !== key))}
              >
                ×
              </Button>
            )}
          </div>
        );
      })}
      <div className="flex items-center justify-between gap-3">
        {!fixed && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setRows((prev) => [...prev, { key: nextKey, row: { materialId: "", unit: "" } }]);
              setNextKey(nextKey + 1);
            }}
          >
            {addLabel}
          </Button>
        )}
        {currency && <p className="ml-auto text-sm font-semibold text-slate-900">Total {formatCurrency(total / 100, currency)}</p>}
      </div>
    </div>
  );
}

function Labelled({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <label className={className}>
      <span className="mb-1 block text-xs text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function TextField({
  field,
  labels,
  row,
  onChange,
}: {
  field: FieldName;
  labels?: Partial<Record<FieldName, string>>;
  row: MaterialRow;
  onChange: (change: Partial<MaterialRow>) => void;
}) {
  return (
    <Labelled label={labels?.[field] ?? FIELDS[field].label} className={field === "expiresOn" ? "sm:w-36" : "sm:w-24"}>
      <Input
        type={field === "expiresOn" ? "date" : "text"}
        inputMode={FIELDS[field].inputMode}
        value={row[field] ?? ""}
        onChange={(e) => onChange({ [field]: e.target.value })}
      />
    </Labelled>
  );
}

/** Supplier and rows for a purchase. Choosing a supplier fills in their last prices. */
export function PurchaseFields({
  suppliers,
  materials,
  prices,
  currency,
  supplierId: initialSupplier = "",
  supplierRequired,
  initial,
  receiving,
}: {
  suppliers: { id: string; name: string }[];
  materials: MaterialUnits[];
  prices: SupplierPrice[];
  currency: string;
  supplierId?: string;
  supplierRequired?: boolean;
  initial?: MaterialRow[];
  receiving?: boolean;
}) {
  const [supplierId, setSupplierId] = useState(initialSupplier);
  return (
    <>
      <FormField label={supplierRequired ? "Supplier" : "Supplier (leave empty for a market or shop)"} htmlFor="supplierId">
        <Select
          id="supplierId"
          name="supplierId"
          value={supplierId}
          onChange={(e) => setSupplierId(e.target.value)}
          required={supplierRequired}
          className="sm:max-w-sm"
        >
          <option value="">{supplierRequired ? "Choose…" : "No supplier"}</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </FormField>
      <MaterialRows
        name="lines"
        materials={materials}
        fields={receiving ? ["quantity", "price", "batch", "expiresOn"] : ["quantity", "price"]}
        initial={initial}
        currency={currency}
        suggest={(materialId) => {
          const last = prices.find((p) => p.supplierId === supplierId && p.materialId === materialId);
          // A pack that was renamed or resized since then would give a wrong price.
          const unit = materials
            .find((m) => m.id === materialId)
            ?.units.find((u) => u.name === last?.unit && u.size === Number(last.unitSize));
          return last && unit ? { unit: unit.name, price: String(Number(last.price)) } : undefined;
        }}
      />
    </>
  );
}

/** Ways a material is bought, as name-and-size rows. */
export function PackRows({ initial, unit }: { initial: { name: string; size: string }[]; unit?: string }) {
  const [rows, setRows] = useState(() => initial.map((row, key) => ({ key, name: row.name, size: String(Number(row.size)) })));
  const [nextKey, setNextKey] = useState(rows.length);
  const edit = (key: number, change: { name?: string; size?: string }) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...change } : r)));
  return (
    <div className="flex flex-col gap-2">
      <input type="hidden" name="packs" value={JSON.stringify(rows.map(({ name, size }) => ({ name, size })))} />
      {rows.map((row) => (
        <div key={row.key} className="flex items-center gap-2">
          <span className="text-sm text-slate-500">1</span>
          <Input aria-label="Pack name" placeholder="Bag" value={row.name} onChange={(e) => edit(row.key, { name: e.target.value })} />
          <span className="text-sm text-slate-500">=</span>
          <Input
            aria-label="Pack size"
            placeholder="25"
            inputMode="decimal"
            value={row.size}
            onChange={(e) => edit(row.key, { size: e.target.value })}
            className="w-24 shrink-0"
          />
          <span className="text-sm text-slate-500">{unit ?? "units"}</span>
          <Button
            type="button"
            variant="ghost"
            aria-label={`Remove ${row.name || "pack"}`}
            onClick={() => setRows((prev) => prev.filter((r) => r.key !== row.key))}
          >
            ×
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => {
          setRows((prev) => [...prev, { key: nextKey, name: "", size: "" }]);
          setNextKey(nextKey + 1);
        }}
      >
        Add a pack
      </Button>
    </div>
  );
}

/** What was wasted: a material in some unit, or whole dishes. */
export function WasteTarget({
  materials,
  dishes,
}: {
  materials: MaterialUnits[];
  dishes: { value: string; name: string }[];
}) {
  const [target, setTarget] = useState("");
  const material = materials.find((m) => target === `material:${m.id}`);
  return (
    <>
      <FormField label="What was wasted" htmlFor="target">
        <Select id="target" name="target" value={target} onChange={(e) => setTarget(e.target.value)} required>
          <option value="">Choose…</option>
          {dishes.length > 0 && (
            <optgroup label="Cooked dishes">
              {dishes.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.name}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Materials">
            {materials.map((m) => (
              <option key={m.id} value={`material:${m.id}`}>
                {m.name}
              </option>
            ))}
          </optgroup>
        </Select>
      </FormField>
      <div className="grid grid-cols-2 gap-3">
        <FormField label="Quantity" htmlFor="quantity">
          <Input id="quantity" name="quantity" inputMode="decimal" required />
        </FormField>
        {material && (
          <FormField label="Unit" htmlFor="unit">
            <Select key={material.id} id="unit" name="unit">
              {material.units.map((u) => (
                <option key={u.name}>{u.name}</option>
              ))}
            </Select>
          </FormField>
        )}
      </div>
    </>
  );
}

/** One box per material. Boxes left empty are not part of the count. */
export function CountRows({ groups }: { groups: { name: string; materials: { id: string; name: string; unit: string }[] }[] }) {
  const [counted, setCounted] = useState<Record<string, string>>({});
  const lines = Object.entries(counted)
    .filter(([, value]) => value.trim() !== "")
    .map(([materialId, value]) => ({ materialId, counted: value }));
  return (
    <div className="flex flex-col gap-5">
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      {groups.map((group) => (
        <fieldset key={group.name} className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-semibold text-slate-900">{group.name}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {group.materials.map((m) => (
              <label key={m.id} className="flex items-center gap-2 text-sm text-slate-700">
                <span className="min-w-0 flex-1">{m.name}</span>
                <Input
                  inputMode="decimal"
                  value={counted[m.id] ?? ""}
                  onChange={(e) => setCounted((prev) => ({ ...prev, [m.id]: e.target.value }))}
                  className="w-28"
                />
                <span className="w-8 text-slate-500">{m.unit}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <p className="text-sm text-slate-500">{lines.length} counted</p>
    </div>
  );
}
