"use client";

import { useEffect, useRef, useState } from "react";
import { useText } from "@/components/language";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QuantityStepper } from "@/components/ui/quantity-stepper";
import type { MenuItemWithOptions } from "@/db/queries/menu";
import type { NewCartItem } from "@/lib/cart";
import { MAX_ITEM_QUANTITY } from "@/lib/cart-limits";
import { formatCurrency } from "@/lib/format";
import { toPaise } from "@/lib/money";

export function hasOptions(item: MenuItemWithOptions) {
  return item.variants.length > 0 || item.groups.length > 0;
}

/** A dish with nothing chosen, for dishes that have no options. */
export function plainItem(item: MenuItemWithOptions): NewCartItem {
  return {
    menuItemId: item.id,
    name: item.name,
    price: Number(item.price),
    taxRate: item.taxRate === null ? undefined : Number(item.taxRate),
  };
}

/** Asks for size, add-ons, a note and quantity. Mount it to open it. */
export function ItemOptionsDialog({
  item,
  currency,
  onAdd,
  onClose,
}: {
  item: MenuItemWithOptions;
  currency: string;
  onAdd: (item: NewCartItem, quantity: number) => void;
  onClose: () => void;
}) {
  const { t } = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const [variantId, setVariantId] = useState(item.variants[0]?.id);
  const [chosen, setChosen] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [quantity, setQuantity] = useState(1);

  // No close() on cleanup: it would fire onClose, and unmounting removes the dialog anyway.
  useEffect(() => dialog.current?.showModal(), []);

  const variant = item.variants.find((v) => v.id === variantId);
  const options = item.groups.flatMap((g) => g.options).filter((o) => chosen.includes(o.id));
  const unit =
    (toPaise(variant?.price ?? item.price) + options.reduce((sum, o) => sum + toPaise(o.price), 0)) / 100;
  const picked = (group: MenuItemWithOptions["groups"][number]) =>
    group.options.filter((o) => chosen.includes(o.id)).length;
  const missing = item.groups.find((g) => picked(g) < g.minSelect);

  function toggle(group: MenuItemWithOptions["groups"][number], optionId: string) {
    setChosen((prev) => {
      if (prev.includes(optionId)) return prev.filter((id) => id !== optionId);
      // With a single choice, picking another one replaces it.
      const kept = group.maxSelect === 1 ? prev.filter((id) => !group.options.some((o) => o.id === id)) : prev;
      return [...kept, optionId];
    });
  }

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-label={item.name}
      className="m-auto max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[var(--radius-lg)] bg-white p-5 shadow-2xl backdrop:bg-slate-900/50"
    >
      <div className="flex flex-col gap-4">
        {item.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- photos live in the restaurant's own storage
          <img src={item.imageUrl} alt="" className="h-44 w-full rounded-[var(--radius-md)] object-cover" />
        )}
        <h2 className="text-lg font-semibold text-slate-900">{item.name}</h2>

        {item.variants.length > 0 && (
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-sm font-medium text-slate-700">{t("Size")}</legend>
            {item.variants.map((v) => (
              <label key={v.id} className="flex items-center gap-3 py-1.5 text-sm">
                <input type="radio" name="variant" checked={v.id === variantId} onChange={() => setVariantId(v.id)} />
                <span className="flex-1">{v.name}</span>
                <span className="text-slate-500">{formatCurrency(v.price, currency)}</span>
              </label>
            ))}
          </fieldset>
        )}

        {item.groups.map((group) => {
          const full = picked(group) >= group.maxSelect;
          return (
            <fieldset key={group.id} className="flex flex-col gap-1">
              <legend className="mb-1 text-sm font-medium text-slate-700">
                {group.name}{" "}
                <span className="font-normal text-slate-500">
                  {group.minSelect > 0 ? t("(choose at least {min}, up to {max})", { min: group.minSelect, max: group.maxSelect }) : t("(up to {max})", { max: group.maxSelect })}
                </span>
              </legend>
              {group.options.map((option) => {
                const checked = chosen.includes(option.id);
                return (
                  <label key={option.id} className="flex items-center gap-3 py-1.5 text-sm">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!checked && full && group.maxSelect > 1}
                      onChange={() => toggle(group, option.id)}
                    />
                    <span className="flex-1">{option.name}</span>
                    {Number(option.price) > 0 && (
                      <span className="text-slate-500">+{formatCurrency(option.price, currency)}</span>
                    )}
                  </label>
                );
              })}
            </fieldset>
          );
        })}

        <div>
          <label htmlFor="item-note" className="mb-1.5 block text-sm font-medium text-slate-700">
            {t("Note for the kitchen")}
          </label>
          <Input
            id="item-note"
            value={note}
            maxLength={200}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("e.g. less spicy")}
          />
        </div>

        <div className="flex items-center justify-between gap-3">
          <QuantityStepper
            quantity={quantity}
            onChange={(next) => setQuantity(Math.min(Math.max(next, 1), MAX_ITEM_QUANTITY))}
          />
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("Cancel")}
            </Button>
            <Button
              type="button"
              disabled={!!missing}
              onClick={() => {
                onAdd(
                  {
                    ...plainItem(item),
                    name: variant ? `${item.name} (${variant.name})` : item.name,
                    price: unit,
                    variantId: variant?.id,
                    modifierIds: options.map((o) => o.id),
                    details: options.map((o) => o.name).join(", ") || undefined,
                    note: note.trim() || undefined,
                  },
                  quantity,
                );
                onClose();
              }}
            >
              {t("Add {price}", { price: formatCurrency(unit * quantity, currency) })}
            </Button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
