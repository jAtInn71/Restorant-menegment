"use client";

import { useRef, useState, useTransition } from "react";
import { unstable_rethrow, useRouter } from "next/navigation";
import type { SendResult, StaffOrderInput } from "@/app/[tenantSlug]/staff/actions";
import { hasOptions, ItemOptionsDialog, plainItem } from "@/components/menu/item-options-dialog";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { QuantityStepper } from "@/components/ui/quantity-stepper";
import type { MenuItemWithOptions } from "@/db/queries/menu";
import { addLine, lineKey, setLineQuantity, toOrderLines, type CartItem } from "@/lib/cart";
import type { DeliveryArea } from "@/lib/delivery";
import { formatCurrency } from "@/lib/format";
import { priceLabel } from "@/lib/menu-price";
import { newRequestKey } from "@/lib/request-key";
import { cn } from "@/lib/utils";

type Lines = ReturnType<typeof toOrderLines>;
type Guest = Pick<StaffOrderInput, "guestCount" | "guestName" | "guestPhone" | "areaId" | "address">;

/** Pick dishes and send them to the kitchen. `ask` says which guest details a new order needs. */
export function OrderPad({
  items,
  categories,
  currency,
  ask,
  send,
  orderBase,
  short = [],
  areas = [],
}: {
  items: MenuItemWithOptions[];
  categories: { id: string; name: string }[];
  currency: string;
  ask: "guests" | "takeaway" | "delivery" | null;
  areas?: DeliveryArea[];
  send: (guest: Guest, lines: Lines, requestKey: string) => Promise<SendResult>;
  /** The order's page is `${orderBase}/${orderId}`. */
  orderBase: string;
  /** Dishes and sizes whose materials have run out. They can still be ordered. */
  short?: string[];
}) {
  const router = useRouter();
  const [lines, setLinesState] = useState<CartItem[]>([]);
  const requestKey = useRef<string>(undefined);
  // `pending` disables the button only after a re-render, too late for a fast double tap.
  const busy = useRef(false);
  const [category, setCategory] = useState<string>();
  const [search, setSearch] = useState("");
  const [choosing, setChoosing] = useState<MenuItemWithOptions>();
  const [guest, setGuest] = useState({ count: "2", name: "", phone: "", areaId: areas[0]?.id, address: "" });
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  // A changed list is a new request; pressing Send again on the same list is a retry.
  function setLines(update: (prev: CartItem[]) => CartItem[]) {
    setLinesState(update);
    requestKey.current = undefined;
  }

  const text = search.trim().toLowerCase();
  const shown = items.filter((i) =>
    text ? i.name.toLowerCase().includes(text) : !category || i.categoryId === category,
  );
  const total = lines.reduce((sum, l) => sum + l.price * l.quantity, 0);
  const count = lines.reduce((sum, l) => sum + l.quantity, 0);

  function submit() {
    if (busy.current) return;
    busy.current = true;
    const key = (requestKey.current ??= newRequestKey());
    setError(undefined);
    startTransition(async () => {
      try {
        const details: Guest =
          ask === "guests"
            ? { guestCount: Number(guest.count) || undefined }
            : ask === "takeaway"
              ? { guestName: guest.name, guestPhone: guest.phone }
              : ask === "delivery"
                ? { guestName: guest.name, guestPhone: guest.phone, areaId: guest.areaId, address: guest.address }
                : {};
        const result = await send(details, toOrderLines(lines), key);
        if (result.orderId) return router.push(`${orderBase}/${result.orderId}`);
        setError(result.error ?? "The order was not sent");
      } catch (err) {
        unstable_rethrow(err);
        setError("We could not confirm this was sent. Check the connection, then press Send again without changing the list.");
      }
      busy.current = false;
    });
  }

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <Input
          type="search"
          aria-label="Search dishes"
          placeholder="Search dishes"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          {[{ id: undefined, name: "All" }, ...categories].map((c) => (
            <button
              key={c.id ?? "all"}
              type="button"
              aria-pressed={category === c.id}
              onClick={() => {
                setCategory(c.id);
                setSearch("");
              }}
              className={cn(
                "rounded-full px-3 py-1.5 text-sm font-medium",
                category === c.id ? "bg-accent text-accent-foreground" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
              )}
            >
              {c.name}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
          {shown.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => (hasOptions(item) ? setChoosing(item) : setLines((prev) => addLine(prev, plainItem(item))))}
              className="flex min-h-20 flex-col justify-between gap-1 rounded-[var(--radius-md)] border border-slate-200 bg-white p-3 text-left text-sm hover:border-accent active:bg-slate-50"
            >
              <span className="font-medium text-slate-900">
                {item.isVeg !== null && (
                  <span
                    aria-label={item.isVeg ? "Veg" : "Non-veg"}
                    className={cn("mr-1.5 inline-block h-2 w-2 rounded-full", item.isVeg ? "bg-emerald-600" : "bg-red-600")}
                  />
                )}
                {item.name}
              </span>
              <span className="text-slate-500">{priceLabel(item, currency)}</span>
              {[item.id, ...item.variants.map((v) => v.id)].some((id) => short.includes(id)) && (
                <span className="text-xs font-medium text-amber-700">Material short</span>
              )}
            </button>
          ))}
          {shown.length === 0 && <p className="col-span-full py-6 text-sm text-slate-500">No dishes found.</p>}
        </div>
      </div>

      <section
        aria-label="Items to send"
        className="card-shadow sticky bottom-0 flex max-h-[60dvh] w-full flex-col gap-3 overflow-y-auto rounded-[var(--radius-lg)] border border-slate-200 bg-white p-4 lg:top-6 lg:max-h-[85dvh] lg:w-80"
      >
        {ask === "guests" && (
          <FormField label="Number of guests" htmlFor="guestCount">
            <Input
              id="guestCount"
              type="number"
              min={1}
              max={500}
              value={guest.count}
              onChange={(e) => setGuest({ ...guest, count: e.target.value })}
            />
          </FormField>
        )}
        {(ask === "takeaway" || ask === "delivery") && (
          <div className="grid grid-cols-2 gap-2">
            <FormField label="Name" htmlFor="guestName">
              <Input id="guestName" value={guest.name} onChange={(e) => setGuest({ ...guest, name: e.target.value })} />
            </FormField>
            <FormField label={ask === "delivery" ? "Phone" : "Phone (optional)"} htmlFor="guestPhone">
              <Input
                id="guestPhone"
                inputMode="tel"
                value={guest.phone}
                onChange={(e) => setGuest({ ...guest, phone: e.target.value })}
              />
            </FormField>
          </div>
        )}
        {ask === "delivery" && (
          <>
            <FormField label="Area" htmlFor="areaId">
              <Select id="areaId" value={guest.areaId} onChange={(e) => setGuest({ ...guest, areaId: e.target.value })}>
                {areas.map((area) => (
                  <option key={area.id} value={area.id}>
                    {area.name} ({formatCurrency(area.charge, currency)})
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Address" htmlFor="address">
              <Input id="address" value={guest.address} onChange={(e) => setGuest({ ...guest, address: e.target.value })} />
            </FormField>
          </>
        )}
        {lines.length === 0 ? (
          <p className="text-sm text-slate-500">Tap dishes to add them.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-slate-100">
            {lines.map((line) => {
              const key = lineKey(line);
              return (
                <li key={key} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900">{line.name}</p>
                    {line.details && <p className="text-xs text-slate-500">{line.details}</p>}
                    {line.note && <p className="text-xs text-amber-700">{line.note}</p>}
                  </div>
                  <QuantityStepper
                    quantity={line.quantity}
                    onChange={(q) => setLines((prev) => setLineQuantity(prev, key, q))}
                  />
                </li>
              );
            })}
          </ul>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <Button type="button" size="lg" disabled={pending || count === 0} onClick={submit}>
          {pending ? "Sending..." : `Send ${count || ""} to kitchen`.replace("  ", " ")}
        </Button>
        {count > 0 && (
          <p className="text-center text-xs text-slate-500">{formatCurrency(total, currency)} before discount and tax</p>
        )}
      </section>

      {choosing && (
        <ItemOptionsDialog
          key={choosing.id}
          item={choosing}
          currency={currency}
          onAdd={(item, quantity) => setLines((prev) => addLine(prev, item, quantity))}
          onClose={() => setChoosing(undefined)}
        />
      )}
    </div>
  );
}
