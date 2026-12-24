import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/tenant-context";
import { getMenuCategories, getMenuItemById, getModifierGroups } from "@/db/queries/menu";
import { PageHeader } from "@/components/ui/page-header";
import { MenuItemForm } from "@/app/[tenantSlug]/owner/menu/menu-item-form";
import { updateItem } from "@/app/[tenantSlug]/owner/menu/actions";

export default async function EditMenuItemPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; itemId: string }>;
}) {
  const { tenantSlug, itemId } = await params;
  const { tenant } = await requirePermission(tenantSlug, "menu");
  const [categories, groups, item] = await Promise.all([
    getMenuCategories(tenant.id),
    getModifierGroups(tenant.id),
    getMenuItemById(tenant.id, itemId),
  ]);
  if (!item) notFound();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Edit dish" />
      <MenuItemForm action={updateItem.bind(null, tenantSlug, itemId)} categories={categories} groups={groups} item={item} />
    </div>
  );
}
