"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTenantRole } from "@/lib/tenant-context";
import { menuItemSchema, flattenZodErrors } from "@/lib/validation";
import { createMenuItem, updateMenuItem, deleteMenuItem, createMenuCategory, getMenuItemById } from "@/db/queries/menu";
import { saveMenuImage, deleteMenuImage } from "@/lib/storage";
import type { FormActionState } from "@/lib/action-state";

function parseMenuItem(formData: FormData) {
  return menuItemSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") || undefined,
    price: formData.get("price"),
    categoryId: formData.get("categoryId") || undefined,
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

export async function createItem(
  tenantSlug: string,
  _prev: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  const { tenant } = await requireTenantRole(tenantSlug, ["owner"]);
  const parsed = parseMenuItem(formData);
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };

  let imageUrl: string | null | undefined;
  try {
    imageUrl = await resolveImageUrl(formData, tenant.id);
  } catch (err) {
    return { fieldErrors: { image: err instanceof Error ? err.message : "Could not save image" } };
  }

  await createMenuItem(tenant.id, {
    ...parsed.data,
    price: parsed.data.price.toString(),
    imageUrl: imageUrl ?? undefined,
  });

  revalidatePath(`/${tenantSlug}/owner/menu`);
  redirect(`/${tenantSlug}/owner/menu`);
}

export async function updateItem(
  tenantSlug: string,
  itemId: string,
  _prev: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  const { tenant } = await requireTenantRole(tenantSlug, ["owner"]);
  const parsed = parseMenuItem(formData);
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };

  const existing = await getMenuItemById(tenant.id, itemId);

  let imageUrl: string | null | undefined;
  try {
    imageUrl = await resolveImageUrl(formData, tenant.id);
  } catch (err) {
    return { fieldErrors: { image: err instanceof Error ? err.message : "Could not save image" } };
  }

  await updateMenuItem(tenant.id, itemId, {
    ...parsed.data,
    price: parsed.data.price.toString(),
    imageUrl,
  });

  if (imageUrl !== undefined && existing?.imageUrl) {
    await deleteMenuImage(existing.imageUrl);
  }

  revalidatePath(`/${tenantSlug}/owner/menu`);
  redirect(`/${tenantSlug}/owner/menu`);
}

export async function deleteItem(tenantSlug: string, itemId: string, _formData: FormData) {
  const { tenant } = await requireTenantRole(tenantSlug, ["owner"]);
  await deleteMenuItem(tenant.id, itemId);
  revalidatePath(`/${tenantSlug}/owner/menu`);
}

export async function addCategory(
  tenantSlug: string,
  _prev: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  const { tenant } = await requireTenantRole(tenantSlug, ["owner"]);
  const name = formData.get("categoryName")?.toString().trim();
  if (!name) return { error: "Category name is required" };

  await createMenuCategory(tenant.id, name);
  revalidatePath(`/${tenantSlug}/owner/menu`);
}
