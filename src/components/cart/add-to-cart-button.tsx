"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useCart } from "@/components/cart/use-cart";

export function AddToCartButton({ menuItemId, name, price }: { menuItemId: string; name: string; price: number }) {
  const { addItem } = useCart();
  const [added, setAdded] = useState(false);

  return (
    <Button
      type="button"
      size="sm"
      onClick={() => {
        addItem({ menuItemId, name, price });
        setAdded(true);
        setTimeout(() => setAdded(false), 1200);
      }}
    >
      {added ? "Added" : "Add to cart"}
    </Button>
  );
}
