import { PackRows } from "@/components/stock-rows";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { Material } from "@/db/queries/materials";
import { STOCK_UNITS, UNIT_LABELS } from "@/lib/stock";

export function MaterialFields({
  material,
  packs = [],
  inUse,
  categories,
}: {
  material?: Material;
  packs?: { name: string; size: string }[];
  inUse?: boolean;
  categories: string[];
}) {
  return (
    <>
      <FormField label="Name" htmlFor="name">
        <Input id="name" name="name" defaultValue={material?.name} placeholder="Basmati rice" required />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={inUse ? "Unit (cannot change once used)" : "Stock is kept in"} htmlFor="unit">
          {inUse && <input type="hidden" name="unit" value={material?.unit} />}
          <Select id="unit" name={inUse ? undefined : "unit"} defaultValue={material?.unit ?? "kg"} disabled={inUse}>
            {STOCK_UNITS.map((u) => (
              <option key={u} value={u}>
                {UNIT_LABELS[u]}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Category" htmlFor="category">
          <Input id="category" name="category" defaultValue={material?.category ?? ""} list="categories" placeholder="Grains" />
          <datalist id="categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </FormField>
        <FormField label="Code (optional)" htmlFor="code">
          <Input id="code" name="code" defaultValue={material?.code ?? ""} />
        </FormField>
        <FormField label="Where it is kept (optional)" htmlFor="storagePlace">
          <Input id="storagePlace" name="storagePlace" defaultValue={material?.storagePlace ?? ""} placeholder="Dry store" />
        </FormField>
      </div>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-slate-700">Packs you buy it in (optional)</legend>
        <p className="mb-2 text-xs text-slate-500">For example 1 Bag = 25, when stock is kept in kg.</p>
        <PackRows initial={packs} unit={inUse ? material?.unit : undefined} />
      </fieldset>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          name="isActive"
          defaultChecked={material?.isActive ?? true}
          className="h-4 w-4 rounded border-slate-300"
        />
        In use
      </label>
    </>
  );
}
