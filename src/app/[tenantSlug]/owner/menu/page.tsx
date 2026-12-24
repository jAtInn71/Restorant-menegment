import Link from "next/link";
import { requirePermission } from "@/lib/tenant-context";
import { getMenuCategories, getMenuItems } from "@/db/queries/menu";
import { PageHeader } from "@/components/ui/page-header";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { AddCategoryForm } from "@/app/[tenantSlug]/owner/menu/add-category-form";
import { deleteItem } from "@/app/[tenantSlug]/owner/menu/actions";
import { priceLabel } from "@/lib/menu-price";
import { ActionForm } from "@/components/ui/action-form";

export default async function OwnerMenuPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const { tenant } = await requirePermission(tenantSlug, "menu");

  const [categories, items] = await Promise.all([getMenuCategories(tenant.id), getMenuItems(tenant.id)]);
  const categoryName = new Map(categories.map((c) => [c.id, c.name]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Menu"
        actions={
          <>
          <Link href={`/${tenantSlug}/owner/menu/addons`} className={buttonVariants("outline", "sm")}>
            Add-ons
          </Link>
          <Link href={`/${tenantSlug}/owner/menu/new`} className={buttonVariants("primary", "sm")}>
            Add dish
          </Link>
          </>
        }
      />

      <AddCategoryForm tenantSlug={tenantSlug} />

      {items.length === 0 ? (
        <EmptyState title="No dishes yet" description="Add your first dish to get started." />
      ) : (
        <DataTable
          rowKey={(item) => item.id}
          rows={items}
          columns={[
            {
              header: "",
              cell: (item) =>
                item.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- local upload, not eligible for next/image remotePatterns
                  <img src={item.imageUrl} alt="" className="h-10 w-10 rounded-[var(--radius-md)] object-cover" />
                ) : (
                  <div className="h-10 w-10 rounded-[var(--radius-md)] bg-slate-100" />
                ),
            },
            { header: "Name", cell: (item) => item.name },
            { header: "Category", cell: (item) => (item.categoryId ? (categoryName.get(item.categoryId) ?? "—") : "—") },
            { header: "Price", cell: (item) => priceLabel(item, tenant.currency) },
            {
              header: "Status",
              cell: (item) => (
                <Badge className={item.isAvailable ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}>
                  {item.isAvailable ? "Available" : "Unavailable"}
                </Badge>
              ),
            },
            {
              header: "",
              className: "text-right",
              cell: (item) => (
                <div className="flex justify-end gap-2">
                  <Link href={`/${tenantSlug}/owner/menu/${item.id}/edit`} className={buttonVariants("outline", "sm")}>
                    Edit
                  </Link>
                  <ActionForm
                    action={deleteItem.bind(null, tenantSlug, item.id)}
                    submit="Delete"
                    variant="destructive"
                    size="sm"
                    confirm={`Delete ${item.name}? Past orders keep it.`}
                  />
                </div>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
