"use client";

import { useCart } from "@/components/cart/use-cart";

export function CartCountBadge() {
  const { itemCount } = useCart();
  if (itemCount === 0) return null;
  return (
    <span className="absolute -right-2 -top-2 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-accent-foreground">
      {itemCount}
    </span>
  );
}
