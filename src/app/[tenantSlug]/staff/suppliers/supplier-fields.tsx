import { MaterialRows } from "@/components/stock-rows";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import type { MaterialUnits } from "@/db/queries/materials";
import type { getSupplier, Supplier } from "@/db/queries/purchases";

type Items = NonNullable<Awaited<ReturnType<typeof getSupplier>>>["items"];

export function SupplierFields({
  supplier,
  items = [],
  materials,
}: {
  supplier?: Supplier;
  items?: Items;
  materials: MaterialUnits[];
}) {
  const text = (name: "contactName" | "phone" | "email" | "gstin" | "address", label: string, props = {}) => (
    <FormField label={label} htmlFor={name}>
      <Input id={name} name={name} defaultValue={supplier?.[name] ?? ""} {...props} />
    </FormField>
  );
  return (
    <>
      <FormField label="Name" htmlFor="name">
        <Input id="name" name="name" defaultValue={supplier?.name} required />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        {text("contactName", "Contact person")}
        {text("phone", "Phone", { inputMode: "tel", placeholder: "9876543210" })}
        {text("email", "Email", { type: "email" })}
        {text("gstin", "GSTIN")}
        <FormField label="Days allowed to pay (0 = on delivery)" htmlFor="paymentDays">
          <Input id="paymentDays" name="paymentDays" type="number" min={0} max={365} defaultValue={supplier?.paymentDays ?? 0} required />
        </FormField>
      </div>
      {text("address", "Address")}
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-slate-700">What they sell, and the price with tax</legend>
        <p className="mb-2 text-xs text-slate-500">
          These prices fill in by themselves when you order. Receiving goods updates them to the latest price.
        </p>
        <MaterialRows
          name="prices"
          materials={materials}
          fields={["price"]}
          initial={items.map(({ line }) => ({ materialId: line.materialId, unit: line.unit, price: String(Number(line.price)) }))}
        />
      </fieldset>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" name="isActive" defaultChecked={supplier?.isActive ?? true} className="h-4 w-4 rounded border-slate-300" />
        In use
      </label>
    </>
  );
}
