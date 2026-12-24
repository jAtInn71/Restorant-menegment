"use client";

import { createContext, useEffect, useState, type ReactNode } from "react";
import { addLine, setLineQuantity, type CartItem, type NewCartItem } from "@/lib/cart";

export interface CartContextValue {
  items: CartItem[];
  addItem: (item: NewCartItem, quantity?: number) => void;
  /** `key` is lineKey(item). A quantity of 0 removes the line. */
  updateQuantity: (key: string, quantity: number) => void;
  clearCart: () => void;
  itemCount: number;
}

export const CartContext = createContext<CartContextValue | null>(null);

function storageKey(tenantSlug: string) {
  return `cart:${tenantSlug}`;
}

export function CartProvider({ tenantSlug, children }: { tenantSlug: string; children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    // Intentional: state starts empty to match the server-rendered (localStorage-less)
    // markup, then syncs from the external localStorage source once mounted on the
    // client. Reading localStorage in a lazy useState initializer instead would cause
    // a hydration mismatch, since SSR has no access to it.
    const raw = localStorage.getItem(storageKey(tenantSlug));
    if (raw) {
      try {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setItems(JSON.parse(raw));
      } catch {
        setItems([]);
      }
    }
    setHydrated(true);
  }, [tenantSlug]);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(storageKey(tenantSlug), JSON.stringify(items));
  }, [items, tenantSlug, hydrated]);

  return (
    <CartContext.Provider
      value={{
        items,
        addItem: (item, quantity) => setItems((prev) => addLine(prev, item, quantity)),
        updateQuantity: (key, quantity) => setItems((prev) => setLineQuantity(prev, key, quantity)),
        clearCart: () => setItems([]),
        itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
      }}
    >
      {children}
    </CartContext.Provider>
  );
}
