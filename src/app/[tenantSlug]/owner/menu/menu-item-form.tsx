"use client";

import { useActionState, useState } from "react";
import { FormField } from "@/components/ui/form-field";
import { FieldError, Input, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormActionState } from "@/lib/action-state";
import { OptionRows } from "@/app/[tenantSlug]/owner/menu/option-rows";
import { Select } from "@/components/ui/select";
import type { MenuItemWithOptions, ModifierGroup } from "@/db/queries/menu";
import type { menuCategories } from "@/db/schema";
import { submitWithoutReset } from "@/lib/submit-without-reset";

const initialState: FormActionState = undefined;

export function MenuItemForm({
  action,
  categories,
  groups,
  item,
}: {
  action: (prevState: FormActionState, formData: FormData) => Promise<FormActionState>;
  categories: (typeof menuCategories.$inferSelect)[];
  groups: ModifierGroup[];
  item?: MenuItemWithOptions;
}) {
  const [state, formAction, pending] = useActionState(action, initialState);
  const [preview, setPreview] = useState<string | null>(null);
  const [removeImage, setRemoveImage] = useState(false);

  return (
    <form onSubmit={submitWithoutReset(formAction)} className="flex max-w-lg flex-col gap-4">
      <FormField label="Name" htmlFor="name" error={state?.fieldErrors?.name}>
        <Input id="name" name="name" defaultValue={item?.name} required />
      </FormField>
      <FormField label="Description" htmlFor="description" error={state?.fieldErrors?.description}>
        <Textarea id="description" name="description" defaultValue={item?.description ?? ""} rows={3} />
      </FormField>
      <FormField label="Price" htmlFor="price" error={state?.fieldErrors?.price}>
        <Input id="price" name="price" type="number" step="0.01" min="0" defaultValue={item?.price} required />
      </FormField>
      <FormField label="Category" htmlFor="categoryId" error={state?.fieldErrors?.categoryId}>
        <Select id="categoryId" name="categoryId" defaultValue={item?.categoryId ?? ""}>
          <option value="">No category</option>
          {categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </Select>
      </FormField>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-slate-700">Sizes (optional)</legend>
        <p className="mb-2 text-xs text-slate-500">
          For example half and full. When a dish has sizes, their prices are used instead of the price above.
        </p>
        <OptionRows name="variants" initial={item?.variants ?? []} addLabel="Add a size" />
        <FieldError>{state?.fieldErrors?.variants}</FieldError>
      </fieldset>
      {groups.length > 0 && (
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-slate-700">Add-ons customers can choose</legend>
          {groups.map((g) => (
            <label key={g.id} className="flex items-center gap-2 py-1 text-sm text-slate-700">
              <input
                type="checkbox"
                name="groupIds"
                value={g.id}
                defaultChecked={item?.groups.some((x) => x.id === g.id)}
                className="h-4 w-4 rounded border-slate-300"
              />
              {g.name} <span className="text-slate-500">({g.options.map((o) => o.name).join(", ")})</span>
            </label>
          ))}
        </fieldset>
      )}
      <FormField label="Tax for this dish, % (empty = restaurant tax)" htmlFor="taxPercent" error={state?.fieldErrors?.taxPercent}>
        <Input
          id="taxPercent"
          name="taxPercent"
          inputMode="decimal"
          defaultValue={item?.taxRate ? String(Number((Number(item.taxRate) * 100).toFixed(2))) : ""}
        />
      </FormField>
      <FormField label="Photo" htmlFor="image" error={state?.fieldErrors?.image}>
        <div className="flex flex-col gap-2">
          {(preview || (item?.imageUrl && !removeImage)) && (
            // eslint-disable-next-line @next/next/no-img-element -- local preview/upload, not eligible for next/image remotePatterns
            <img
              src={preview ?? item?.imageUrl ?? ""}
              alt="Dish preview"
              className="h-32 w-32 rounded-[var(--radius-md)] object-cover"
            />
          )}
          <input
            id="image"
            name="image"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            onChange={(e) => {
              const file = e.target.files?.[0];
              setPreview(file ? URL.createObjectURL(file) : null);
              if (file) setRemoveImage(false);
            }}
            className="text-sm text-slate-700 file:mr-3 file:rounded-[var(--radius-md)] file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-slate-700 hover:file:bg-slate-200"
          />
          {item?.imageUrl && (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                name="removeImage"
                checked={removeImage}
                onChange={(e) => setRemoveImage(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Remove current photo
            </label>
          )}
        </div>
      </FormField>
      <div className="flex gap-6">
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" name="isVeg" defaultChecked={item?.isVeg ?? false} className="h-4 w-4 rounded border-slate-300" />
          Vegetarian
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            name="isAvailable"
            defaultChecked={item?.isAvailable ?? true}
            className="h-4 w-4 rounded border-slate-300"
          />
          Available
        </label>
      </div>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      <SubmitButton pending={pending}>{item ? "Save changes" : "Add dish"}</SubmitButton>
    </form>
  );
}
