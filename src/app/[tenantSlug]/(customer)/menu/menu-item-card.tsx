import { Card } from "@/components/ui/card";
import { VegMark } from "@/components/ui/veg-mark";
import { AddToCartButton } from "@/components/cart/add-to-cart-button";
import type { MenuItemWithOptions } from "@/db/queries/menu";
import { getText } from "@/lib/language";
import { priceLabel } from "@/lib/menu-price";

/** On phones the photo sits beside the text, so more dishes fit on the screen. */
export async function MenuItemCard({
  item,
  currency,
  canOrder,
  fillPhoto,
}: {
  item: MenuItemWithOptions;
  currency: string;
  canOrder: boolean;
  /** Other dishes have photos, so one without needs something in its place. */
  fillPhoto: boolean;
}) {
  const { t } = await getText();
  return (
    <Card className="group flex flex-row-reverse overflow-hidden sm:flex-col">
      {item.imageUrl && (
        <div className="w-32 shrink-0 overflow-hidden bg-slate-100 sm:aspect-[4/3] sm:w-full">
          {/* eslint-disable-next-line @next/next/no-img-element -- photos live in the restaurant's own storage */}
          <img
            src={item.imageUrl}
            alt={item.name}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        </div>
      )}
      {!item.imageUrl && fillPhoto && (
        <div aria-hidden="true" className="font-display hidden aspect-[4/3] w-full items-center justify-center bg-accent/10 text-6xl font-semibold text-accent/40 sm:flex">
          {item.name.charAt(0)}
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-4">
        <h3 className="flex items-start gap-2 font-semibold text-slate-900">
          {item.isVeg !== null && <VegMark isVeg={item.isVeg} className="mt-1" />}
          {item.name}
        </h3>
        {item.description && <p className="line-clamp-2 text-sm text-slate-600">{item.description}</p>}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2">
          <span className="font-semibold text-slate-900">{priceLabel(item, currency, (price) => t("from {price}", { price }))}</span>
          {canOrder && <AddToCartButton item={item} currency={currency} />}
        </div>
      </div>
    </Card>
  );
}
