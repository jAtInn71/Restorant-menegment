import Link from "next/link";
import { getMenuCategories, getMenuItems } from "@/db/queries/menu";
import { getTenantAccount, getTenantBySlug } from "@/lib/tenant-context";
import { getOutlets } from "@/db/queries/outlets";
import { MenuItemCard } from "@/app/[tenantSlug]/(customer)/menu/menu-item-card";
import { EmptyState } from "@/components/ui/empty-state";
import { getText } from "@/lib/language";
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
  const { t } = await getText();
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

  // Dishes without a category come last, under their own heading.
  const sections = [...categories, { id: null, name: t("More dishes") }]
    .map(({ id, name }) => ({ id, name, items: items.filter((item) => item.categoryId === id) }))
    .filter((section) => section.items.length > 0);
  const shown = category ? sections.filter((section) => section.id === category) : sections;
  const photos = items.flatMap((item) => (item.imageUrl ? [item.imageUrl] : [])).slice(0, 3);
  const chip = (active: boolean) =>
    cn(
      "shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors",
      active ? "bg-accent text-accent-foreground shadow-sm" : "border border-slate-200 bg-white text-slate-700 hover:border-accent",
    );

  return (
    <div className="flex flex-col gap-6">
      <section className="flex items-center justify-between gap-6 overflow-hidden rounded-[var(--radius-lg)] bg-accent px-5 py-7 text-accent-foreground sm:px-9 sm:py-10">
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-5xl">{tenant.name}</h1>
          <p className="mt-2 text-sm opacity-90 sm:text-base">
            {canOrder ? t("Choose your dishes and order from here.") : t("Not taking online orders right now. Please order at the counter.")}
          </p>
        </div>
        {photos.length === 3 && (
          <div aria-hidden="true" className="hidden shrink-0 -space-x-6 sm:flex">
            {photos.map((src) => (
              // eslint-disable-next-line @next/next/no-img-element -- photos live in the restaurant's own storage
              <img key={src} src={src} alt="" className="h-28 w-28 rounded-full border-4 border-white object-cover shadow-lg lg:h-36 lg:w-36" />
            ))}
          </div>
        )}
      </section>

      {sections.length > 1 && (
        <nav aria-label={t("Categories")} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          <Link href={`/${tenantSlug}/menu`} aria-current={!category ? "page" : undefined} className={chip(!category)}>
            {t("All")}
          </Link>
          {sections.map(
            ({ id, name }) =>
              id && (
                <Link
                  key={id}
                  href={`/${tenantSlug}/menu?category=${id}`}
                  aria-current={category === id ? "page" : undefined}
                  className={chip(category === id)}
                >
                  {name}
                </Link>
              ),
          )}
        </nav>
      )}

      {shown.length === 0 ? (
        <EmptyState title={t("No dishes here yet")} description={t("Check back soon.")} />
      ) : (
        shown.map((section) => (
          <section key={section.id ?? "other"} className="flex flex-col gap-3">
            {sections.length > 1 && <h2 className="text-xl font-semibold tracking-tight">{section.name}</h2>}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {section.items.map((item) => (
                <MenuItemCard key={item.id} item={item} currency={tenant.currency} canOrder={canOrder} fillPhoto={photos.length > 0} />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
