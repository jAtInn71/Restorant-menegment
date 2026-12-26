// Stock arithmetic. Quantities and values are whole ten-thousandths ("4dp"
// integers), so adding thousands of ledger lines never drifts.

export const STOCK_UNITS = ["kg", "g", "l", "ml", "pcs"] as const;
export type StockUnit = (typeof STOCK_UNITS)[number];
export const UNIT_LABELS: Record<StockUnit, string> = {
  kg: "kilogram (kg)",
  g: "gram (g)",
  l: "litre (l)",
  ml: "millilitre (ml)",
  pcs: "pieces (pcs)",
};
export const WASTE_REASONS = ["expired", "spoiled", "burnt", "spilled", "staff_meal", "returned", "cancelled", "transit"] as const;
export type WasteReason = (typeof WASTE_REASONS)[number];
/** "cancelled" (cooked, then cancelled) and "transit" (missing from a transfer) are set by the app, never chosen by hand. */
export const CHOOSABLE_REASONS = WASTE_REASONS.filter((r) => r !== "cancelled" && r !== "transit");
export const REASON_LABELS: Record<WasteReason, string> = {
  expired: "Expired",
  spoiled: "Spoiled",
  burnt: "Burnt",
  spilled: "Spilled",
  staff_meal: "Staff meal",
  returned: "Returned by a guest",
  cancelled: "Cooked, then cancelled",
  transit: "Missing from a transfer",
};

export const STOCK_KINDS = ["opening", "purchase", "purchase_reversal", "sale", "waste", "count", "cost", "transfer_out", "transfer_in", "used", "made"] as const;
export type StockKind = (typeof STOCK_KINDS)[number];
/** Goods that arrive with a value of their own. Everything else moves at the average cost. */
export const bringsValue = (kind: StockKind, quantity: number) =>
  quantity > 0 && ["opening", "purchase", "transfer_in", "made"].includes(kind);

const FAMILIES: Partial<Record<StockUnit, number>>[] = [{ kg: 1000, g: 1 }, { l: 1000, ml: 1 }, { pcs: 1 }];

/** Units that can stand in for the material's own, with their size in it: 1 g is 0.001 kg. */
export function relatedUnits(unit: StockUnit): { name: StockUnit; size: number }[] {
  const family = FAMILIES.find((f) => unit in f)!;
  const others = (Object.keys(family) as StockUnit[]).filter((u) => u !== unit);
  return [unit, ...others].map((name) => ({ name, size: family[name]! / family[unit]! }));
}

export const to4 = (value: number | string) => Math.round(Number(value) * 10_000);
export const from4 = (value: number) => (value / 10_000).toFixed(4);
/** "0.2500" → "0.25", with thousands separated. */
export const formatQuantity = (value: number | string, unit?: string) =>
  `${Number(value).toLocaleString("en-IN", { maximumFractionDigits: 4 })}${unit ? ` ${unit}` : ""}`;

/** Paise for a quantity at a price, e.g. 2.5 bags at ₹1,200. Works on thousandths to avoid float error. */
export const lineAmount = (quantity: number | string, price: number | string) =>
  Math.round((Math.round(Number(quantity) * 1000) * Math.round(Number(price) * 100)) / 1000);

/** How much of a material an outlet has. `unitCost` is rupees per unit, kept for when stock is zero or below. */
export type Level = { quantity: number; value: number; unitCost: number };
export const EMPTY_LEVEL: Level = { quantity: 0, value: 0, unitCost: 0 };

/**
 * Goods coming in at a known price. Below zero, the missing goods were charged
 * at a guess, so `correction` replaces that guess with the price just paid.
 */
export function receive(level: Level, quantity: number, value: number): { level: Level; correction: number } {
  const total = level.quantity + quantity;
  if (level.quantity < 0) {
    const unitCost = value / quantity;
    const corrected = Math.round(total * unitCost);
    return {
      level: { quantity: total, value: corrected, unitCost },
      correction: corrected - (level.value + value),
    };
  }
  return { level: { quantity: total, value: level.value + value, unitCost: (level.value + value) / total }, correction: 0 };
}

/** Goods going out (or found, when negative) at the average cost. Returns what they were worth. */
export function issue(level: Level, quantity: number): { level: Level; value: number } {
  const left = level.quantity - quantity;
  let value: number;
  if (left === 0) value = level.value;
  else if (quantity > 0 && left > 0) value = Math.round(level.value * (quantity / level.quantity));
  else if (quantity > 0 && level.quantity > 0) value = level.value - Math.round(left * level.unitCost);
  else value = Math.round(quantity * level.unitCost);
  return { level: { ...level, quantity: left, value: level.value - value }, value };
}

/** What stock would be had these movements been the only ones. Cost corrections are worked out again. */
export function replay(movements: { kind: StockKind; quantity: number; value: number }[]): Level {
  let level = EMPTY_LEVEL;
  for (const m of movements) {
    if (m.kind === "cost" || m.quantity === 0) continue;
    level =
      bringsValue(m.kind, m.quantity)
        ? receive(level, m.quantity, m.value).level
        : issue(level, -m.quantity).level;
  }
  return level;
}
