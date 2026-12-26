"use client";

import { useState } from "react";
import { useCart } from "@/components/cart/use-cart";
import { useText } from "@/components/language";
import { hasOptions, ItemOptionsDialog, plainItem } from "@/components/menu/item-options-dialog";
import { Button } from "@/components/ui/button";
import type { MenuItemWithOptions } from "@/db/queries/menu";
import type { NewCartItem } from "@/lib/cart";

export function AddToCartButton({ item, currency }: { item: MenuItemWithOptions; currency: string }) {
  const { t } = useText();
  const { addItem } = useCart();
  const [added, setAdded] = useState(false);
  const [choosing, setChoosing] = useState(false);

  function add(line: NewCartItem, quantity = 1) {
    addItem(line, quantity);
    setAdded(true);
    setTimeout(() => setAdded(false), 1200);
  }

  return (
    <>
      <Button type="button" size="sm" onClick={() => (hasOptions(item) ? setChoosing(true) : add(plainItem(item)))}>
        {added ? t("Added") : hasOptions(item) ? t("Choose") : t("Add to cart")}
      </Button>
      {choosing && (
        <ItemOptionsDialog item={item} currency={currency} onAdd={add} onClose={() => setChoosing(false)} />
      )}
    </>
  );
}
