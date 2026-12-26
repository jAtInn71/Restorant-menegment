"use client";

import { useCart } from "@/components/cart/use-cart";

export function CartCountBadge() {
  const { itemCount } = useCart();
  if (itemCount === 0) return null;
  return (
    <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-xs font-semibold text-accent-foreground">
      {itemCount}
    </span>
  );
}
