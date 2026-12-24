import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AddToCartButton } from "@/components/cart/add-to-cart-button";
import type { MenuItemWithOptions } from "@/db/queries/menu";
import { priceLabel } from "@/lib/menu-price";

export function MenuItemCard({ item, currency, canOrder }: { item: MenuItemWithOptions; currency: string; canOrder: boolean }) {
  return (
    <Card className="flex flex-col overflow-hidden">
      {item.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- arbitrary tenant-supplied URLs, not whitelistable via next/image remotePatterns
        <img src={item.imageUrl} alt={item.name} className="h-36 w-full object-cover" />
      )}
      <CardContent className="flex flex-1 flex-col gap-2 pt-5">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-medium text-slate-900">{item.name}</h3>
          {item.isVeg !== null && (
            <Badge className={item.isVeg ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}>
              {item.isVeg ? "Veg" : "Non-veg"}
            </Badge>
          )}
        </div>
        {item.description && <p className="line-clamp-2 text-sm text-slate-500">{item.description}</p>}
        <div className="mt-auto flex items-center justify-between pt-2">
          <span className="font-semibold text-slate-900">{priceLabel(item, currency)}</span>
          {canOrder && <AddToCartButton item={item} currency={currency} />}
        </div>
      </CardContent>
    </Card>
  );
}
