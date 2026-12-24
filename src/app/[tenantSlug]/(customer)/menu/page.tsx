import Link from "next/link";
import { getMenuCategories, getMenuItems } from "@/db/queries/menu";
import { getTenantAccount, getTenantBySlug } from "@/lib/tenant-context";
import { getOutlets } from "@/db/queries/outlets";
import { MenuItemCard } from "@/app/[tenantSlug]/(customer)/menu/menu-item-card";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/utils";

export default async function MenuPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ category?: string }>;
}) {
  const { tenantSlug } = await params;
  const { category } = await searchParams;
  const tenant = await getTenantBySlug(tenantSlug);
  if (!tenant) return null;

  const [categories, items, outlets, account] = await Promise.all([
    getMenuCategories(tenant.id),
    getMenuItems(tenant.id, { onlyAvailable: true }),
    getOutlets(tenant.id, { onlyActive: true }),
    getTenantAccount(tenant.id),
  ]);
  // The same rule as at checkout, so that nobody fills a cart for nothing.
  const canOrder = account.canChange && outlets.some((o) => o.acceptingOrders);

  const filteredItems = category ? items.filter((item) => item.categoryId === category) : items;

  return (
    <div className="flex flex-col gap-6">
      {!canOrder && (
        <p className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-900">
          Not taking online orders right now. Please order at the counter.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Link
          href={`/${tenantSlug}/menu`}
          className={cn(
            "rounded-full px-3 py-1.5 text-sm font-medium",
            !category ? "bg-accent text-accent-foreground" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
          )}
        >
          All
        </Link>
        {categories.map((cat) => (
          <Link
            key={cat.id}
            href={`/${tenantSlug}/menu?category=${cat.id}`}
            className={cn(
              "rounded-full px-3 py-1.5 text-sm font-medium",
              category === cat.id ? "bg-accent text-accent-foreground" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
            )}
          >
            {cat.name}
          </Link>
        ))}
      </div>

      {filteredItems.length === 0 ? (
        <EmptyState title="No dishes here yet" description="Check back soon." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredItems.map((item) => (
            <MenuItemCard key={item.id} item={item} currency={tenant.currency} canOrder={canOrder} />
          ))}
        </div>
      )}
    </div>
  );
}
