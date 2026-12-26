import Link from "next/link";
import { requirePermission } from "@/lib/tenant-context";
import { getMenuCategories, getMenuItems } from "@/db/queries/menu";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { VegMark } from "@/components/ui/veg-mark";
import { PlusIcon } from "@heroicons/react/20/solid";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { AddCategoryForm } from "@/app/[tenantSlug]/owner/menu/add-category-form";
import { QuickPhoto } from "@/app/[tenantSlug]/owner/menu/quick-photo";
import { deleteItem } from "@/app/[tenantSlug]/owner/menu/actions";
import { priceLabel } from "@/lib/menu-price";
import { ActionForm } from "@/components/ui/action-form";

export default async function OwnerMenuPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ category?: string; q?: string }>;
}) {
  const { tenantSlug } = await params;
  const { category, q: search } = await searchParams;
  const { tenant } = await requirePermission(tenantSlug, "menu");

  const [categories, items] = await Promise.all([getMenuCategories(tenant.id), getMenuItems(tenant.id)]);
  const q = typeof search === "string" ? search.trim().slice(0, 60) : "";
  const current = categories.find((c) => c.id === category);
  const shown = items.filter((item) => (!current || item.categoryId === current.id) && item.name.toLowerCase().includes(q.toLowerCase()));
  const base = `/${tenantSlug}/owner/menu`;
  const links = [
    { id: undefined, name: "All dishes", count: items.length },
    ...categories.map((c) => ({ id: c.id, name: c.name, count: items.filter((item) => item.categoryId === c.id).length })),
  ];

  const withoutPhoto = items.filter((item) => !item.imageUrl).length;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Menu"
        description={
          withoutPhoto > 0
            ? `${withoutPhoto} of ${items.length} dishes without a photo. Click "Add photo" on a dish.`
            : undefined
        }
        actions={
          <>
          <Link href={`/${tenantSlug}/owner/menu/addons`} className={buttonVariants("outline", "sm")}>
            Add-ons
          </Link>
          <Link href={`/${tenantSlug}/owner/menu/new`} className={buttonVariants("primary", "sm")}>
            <PlusIcon aria-hidden="true" className="h-4 w-4" />
            Add dish
          </Link>
          </>
        }
      />

      <div className="grid items-start gap-5 lg:grid-cols-[14rem_1fr]">
        <div className="flex min-w-0 flex-col gap-4">
          <nav aria-label="Categories" className="card-shadow flex gap-1 overflow-x-auto rounded-[var(--radius-lg)] border border-[#efe6dc] bg-white p-2 lg:flex-col">
            {links.map((c) => (
              <Link
                key={c.id ?? "all"}
                href={c.id ? `${base}?category=${c.id}` : base}
                aria-current={current?.id === c.id ? "page" : undefined}
                className={cn(
                  "flex shrink-0 items-center justify-between gap-3 rounded-[var(--radius-md)] px-3 py-2 text-sm font-medium",
                  current?.id === c.id ? "bg-leaf/12 font-semibold text-accent" : "text-slate-700 hover:bg-cream",
                )}
              >
                {c.name}
                <span className="text-xs text-slate-600">{c.count}</span>
              </Link>
            ))}
          </nav>
          <AddCategoryForm tenantSlug={tenantSlug} />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <form role="search" className="flex gap-2">
            {current && <input type="hidden" name="category" value={current.id} />}
            <Input key={q} type="search" name="q" defaultValue={q} maxLength={60} aria-label="Search dishes" placeholder="Search dishes" className="rounded-full px-4" />
            <Button variant="outline" className="rounded-full">
              Search
            </Button>
          </form>
          {shown.length === 0 ? (
            <EmptyState
              title={items.length === 0 ? "No dishes yet" : "No dish here"}
              description={items.length === 0 ? "Add your first dish to get started." : "Try another category or another word."}
            />
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 2xl:grid-cols-4">
              {shown.map((item) => (
                <li key={item.id}>
                  <Card className="flex h-full flex-col gap-2 p-2.5">
                    <QuickPhoto tenantSlug={tenantSlug} itemId={item.id} name={item.name} src={item.imageUrl} />
                    <div className="flex flex-1 flex-col gap-1 px-1.5 pb-1">
                      <h2 className="flex items-start gap-1.5 text-sm font-semibold text-slate-900">
                        {item.isVeg !== null && <VegMark isVeg={item.isVeg} className="mt-0.5" />}
                        {item.name}
                      </h2>
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <p className="text-sm font-bold text-accent">{priceLabel(item, tenant.currency)}</p>
                        {!item.isAvailable && <Badge className="bg-slate-200 text-slate-800">Not available</Badge>}
                      </div>
                      <div className="mt-auto flex flex-wrap items-start gap-1.5 pt-1.5">
                        <Link href={`${base}/${item.id}/edit`} aria-label={`Edit ${item.name}`} className={buttonVariants("outline", "sm")}>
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
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
