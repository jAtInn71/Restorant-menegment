"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireChange, type Tenant } from "@/lib/tenant-context";
import {
  flattenZodErrors,
  menuItemSchema,
  modifierGroupSchema,
  percentToRate,
  variantsSchema,
} from "@/lib/validation";
import {
  createMenuCategory,
  deleteMenuItem,
  deleteModifierGroup,
  getMenuItemById,
  saveMenuItem,
  saveModifierGroup,
  setMenuItemPhoto,
} from "@/db/queries/menu";
import { runAction } from "@/lib/run-action";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/lib/utils";
import { saveMenuImage, deleteMenuImage } from "@/lib/storage";
import type { FormActionState } from "@/lib/action-state";

function parseMenuItem(formData: FormData) {
  return menuItemSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") || undefined,
    price: formData.get("price"),
    categoryId: formData.get("categoryId") || undefined,
    taxPercent: formData.get("taxPercent") ?? "",
    isVeg: formData.get("isVeg") === "on",
    isAvailable: formData.get("isAvailable") === "on",
  });
}

async function resolveImageUrl(formData: FormData, tenantId: string): Promise<string | null | undefined> {
  const image = formData.get("image");
  if (image instanceof File && image.size > 0) {
    return saveMenuImage(tenantId, image);
  }
  if (formData.get("removeImage") === "on") return null;
  return undefined;
}

/** Sizes and add-on options arrive as JSON from the rows the form shows. */
function parseRows(formData: FormData, field: string): unknown {
  try {
    return JSON.parse(formData.get(field)?.toString() || "[]");
  } catch {
    return null;
  }
}

async function saveItem(tenantSlug: string, itemId: string | null, formData: FormData): Promise<FormActionState> {
  let tenant!: Tenant;
  const access = await runAction(async () => {
    ({ tenant } = await requireChange(tenantSlug, "menu"));
  });
  if (access.error) return access;
  const parsed = parseMenuItem(formData);
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  const sizes = variantsSchema.safeParse(parseRows(formData, "variants"));
  if (!sizes.success) return { fieldErrors: { variants: sizes.error.issues[0].message } };
  const groupIds = formData.getAll("groupIds").map(String).filter(isUuid);
  const existing = itemId ? await getMenuItemById(tenant.id, itemId) : null;

  let imageUrl: string | null | undefined;
  try {
    imageUrl = await resolveImageUrl(formData, tenant.id);
  } catch (err) {
    return { fieldErrors: { image: err instanceof Error ? err.message : "Could not save image" } };
  }

  const { taxPercent, price, ...rest } = parsed.data;
  const result = await runAction(() =>
    saveMenuItem(
      tenant.id,
      itemId,
      { ...rest, price: price.toString(), imageUrl, taxRate: taxPercent ? percentToRate(taxPercent) : null },
      sizes.data,
      groupIds,
    ),
  );
  if (result.error) return result;
  if (imageUrl !== undefined && existing?.imageUrl) await deleteMenuImage(existing.imageUrl);

  revalidatePath(`/${tenantSlug}`, "layout");
  redirect(`/${tenantSlug}/owner/menu`);
}

export async function createItem(tenantSlug: string, _prev: FormActionState, formData: FormData) {
  return saveItem(tenantSlug, null, formData);
}

export async function updateItem(tenantSlug: string, itemId: string, _prev: FormActionState, formData: FormData) {
  return saveItem(tenantSlug, itemId, formData);
}

/** Replaces only the photo of a dish, straight from the menu list. */
export async function changePhoto(tenantSlug: string, itemId: string, formData: FormData): Promise<FormActionState> {
  let tenant!: Tenant;
  const access = await runAction(async () => {
    ({ tenant } = await requireChange(tenantSlug, "menu"));
    if (!isUuid(itemId)) throw new AppError("This dish was not found");
  });
  if (access.error) return access;
  const image = formData.get("image");
  if (!(image instanceof File) || image.size === 0) return { error: "Choose a photo" };
  let imageUrl: string;
  try {
    imageUrl = await saveMenuImage(tenant.id, image);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not save image" };
  }
  const result = await runAction(async () => {
    const old = await setMenuItemPhoto(tenant.id, itemId, imageUrl);
    if (old) await deleteMenuImage(old);
  });
  // The dish was deleted meanwhile: do not leave its photo behind.
  if (result.error) await deleteMenuImage(imageUrl);
  else revalidatePath(`/${tenantSlug}`, "layout");
  return result;
}

export async function saveGroup(
  tenantSlug: string,
  groupId: string | null,
  _prev: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  const parsed = modifierGroupSchema.safeParse({
    ...Object.fromEntries(formData),
    options: parseRows(formData, "options"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  return runAction(async () => {
    const { tenant } = await requireChange(tenantSlug, "menu");
    await saveModifierGroup(tenant.id, groupId, parsed.data);
    revalidatePath(`/${tenantSlug}`, "layout");
  });
}

export async function deleteGroup(tenantSlug: string, groupId: string): Promise<FormActionState> {
  return runAction(async () => {
    const { tenant } = await requireChange(tenantSlug, "menu");
    await deleteModifierGroup(tenant.id, groupId);
    revalidatePath(`/${tenantSlug}`, "layout");
  });
}

export async function deleteItem(tenantSlug: string, itemId: string): Promise<FormActionState> {
  return runAction(async () => {
    const { tenant } = await requireChange(tenantSlug, "menu");
    await deleteMenuItem(tenant.id, itemId);
    revalidatePath(`/${tenantSlug}`, "layout");
  });
}

export async function addCategory(
  tenantSlug: string,
  _prev: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  const name = formData.get("categoryName")?.toString().trim();
  if (!name) return { error: "Category name is required" };

  return runAction(async () => {
    const { tenant } = await requireChange(tenantSlug, "menu");
    await createMenuCategory(tenant.id, name);
    revalidatePath(`/${tenantSlug}/owner/menu`);
  });
}
