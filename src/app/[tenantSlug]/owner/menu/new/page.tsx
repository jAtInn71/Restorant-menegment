import { requireTenantRole } from "@/lib/tenant-context";
import { getMenuCategories } from "@/db/queries/menu";
import { PageHeader } from "@/components/ui/page-header";
import { MenuItemForm } from "@/app/[tenantSlug]/owner/menu/menu-item-form";
import { createItem } from "@/app/[tenantSlug]/owner/menu/actions";

export default async function NewMenuItemPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const { tenant } = await requireTenantRole(tenantSlug, ["owner"]);
  const categories = await getMenuCategories(tenant.id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Add dish" />
      <MenuItemForm action={createItem.bind(null, tenantSlug)} categories={categories} />
    </div>
  );
}
