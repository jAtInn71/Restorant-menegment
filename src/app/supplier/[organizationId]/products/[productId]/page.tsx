import { notFound } from "next/navigation";
import { saveProductAction } from "@/app/supplier/[organizationId]/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { getProduct } from "@/db/queries/supplier-organizations";
import { STOCK_UNITS, UNIT_LABELS } from "@/lib/stock";
import { requireSupplierAccess } from "@/lib/supplier-context";
import { isUuid } from "@/lib/utils";

/** Also the form for a new product, at /products/new. */
export default async function ProductPage({ params }: { params: Promise<{ organizationId: string; productId: string }> }) {
  const { organizationId, productId } = await params;
  const { organization } = await requireSupplierAccess(organizationId, "owner");
  const isNew = productId === "new";
  const found = !isNew && isUuid(productId) ? await getProduct(organization.id, productId) : null;
  if (!isNew && !found) notFound();
  const { product, packFixed = false } = found ?? {};
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={product?.name ?? "New product"} />
      <Card className="max-w-2xl">
        <CardContent className="pt-5">
          <ActionForm action={saveProductAction.bind(null, organization.id, product?.id ?? null)} submit="Save product">
            <FormField label="Name" htmlFor="name">
              <Input id="name" name="name" defaultValue={product?.name} placeholder="Basmati rice" required />
            </FormField>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Your code (optional)" htmlFor="code">
                <Input id="code" name="code" defaultValue={product?.code ?? ""} />
              </FormField>
              <FormField label="Category (optional)" htmlFor="category">
                <Input id="category" name="category" defaultValue={product?.category ?? ""} placeholder="Grains" />
              </FormField>
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1.5 text-sm font-medium text-slate-700">Pack you sell</legend>
              <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
                <span>1</span>
                <Input aria-label="Pack name" name="pack" defaultValue={product?.pack} placeholder="Bag" readOnly={packFixed} required className="w-28" />
                <span>=</span>
                <Input
                  aria-label="Amount in one pack"
                  name="size"
                  inputMode="decimal"
                  defaultValue={product ? String(Number(product.size)) : ""}
                  placeholder="25"
                  readOnly={packFixed}
                  required
                  className="w-24"
                />
                {packFixed ? (
                  <>
                    <input type="hidden" name="unit" value={product!.unit} />
                    <span>{product!.unit}</span>
                  </>
                ) : (
                  <Select aria-label="Unit" name="unit" defaultValue={product?.unit ?? "kg"} className="w-44">
                    {STOCK_UNITS.map((unit) => (
                      <option key={unit} value={unit}>
                        {UNIT_LABELS[unit]}
                      </option>
                    ))}
                  </Select>
                )}
              </div>
              <p className="text-xs text-slate-500">
                {packFixed
                  ? "Restaurants already use this pack, so it cannot change. Add a new product for another pack."
                  : "Sold loose? Write 1 kg = 1 kg. Another pack size is another product."}
              </p>
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-3">
              <FormField label="Price for one pack, GST included" htmlFor="price">
                <Input id="price" name="price" inputMode="decimal" defaultValue={product ? String(Number(product.price)) : ""} required />
              </FormField>
              <FormField label="GST %" htmlFor="gstRate">
                <Input
                  id="gstRate"
                  name="gstRate"
                  inputMode="decimal"
                  defaultValue={product ? String(Number((Number(product.gstRate) * 100).toFixed(2))) : "5"}
                  required
                />
              </FormField>
              <FormField label="HSN code (optional)" htmlFor="hsnCode">
                <Input id="hsnCode" name="hsnCode" inputMode="numeric" defaultValue={product?.hsnCode ?? ""} />
              </FormField>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" name="isActive" defaultChecked={product?.isActive ?? true} className="h-4 w-4 rounded border-slate-300" />
              For sale now
            </label>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
