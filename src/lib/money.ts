// All bill arithmetic happens in whole paise so totals never pick up
// floating-point error. The cart preview, open orders and final bills all use
// this one function, so they can never disagree.

export type PricedLine = { price: number | string; quantity: number; taxRate: number | string };
export type Discount = { type: "amount" | "percent"; value: number | string } | null;
/** Rupee strings, as stored on bills. `rate` is the full GST rate as a fraction; CGST and SGST are half each. */
export type TaxLine = { rate: number; taxable: string; cgst: string; sgst: string };

export const toPaise = (rupees: number | string) => Math.round(Number(rupees) * 100);
/** Paise to the "12.34" form that numeric columns store. */
export const fromPaise = (paise: number) => (paise / 100).toFixed(2);

export type Totals = {
  subtotal: number;
  discount: number;
  /** Never discounted; its tax is part of `tax` and `taxLines`. */
  delivery: number;
  taxable: number;
  tax: number;
  roundOff: number;
  total: number;
  taxLines: { basisPoints: number; taxable: number; half: number }[];
};

/** Every amount in the result is in paise. `taxRate` is a fraction with up to 4 decimals (0.05 = 5%). */
export function calculateTotals(
  lines: PricedLine[],
  opts: { pricesIncludeTax?: boolean; roundOff?: boolean; discount?: Discount; delivery?: { charge: number | string; taxRate: number | string } } = {},
): Totals {
  const groups = new Map<number, number>();
  for (const line of lines) {
    const basisPoints = Math.round(Number(line.taxRate) * 10_000);
    groups.set(basisPoints, (groups.get(basisPoints) ?? 0) + toPaise(line.price) * line.quantity);
  }
  const rates = [...groups].sort(([a], [b]) => a - b);
  const subtotal = rates.reduce((sum, [, amount]) => sum + amount, 0);

  const { discount: rule } = opts;
  const wanted = !rule
    ? 0
    : rule.type === "percent"
      ? Math.round((subtotal * toPaise(rule.value)) / 10_000)
      : toPaise(rule.value);
  const discount = Math.min(Math.max(wanted, 0), subtotal);

  // Share the discount between tax rates in proportion; working from running
  // totals means the shares always add up to exactly the discount.
  let seen = 0;
  let shared = 0;
  const nets = new Map<number, number>();
  for (const [basisPoints, amount] of rates) {
    seen += amount;
    const upTo = subtotal === 0 ? 0 : Math.round((discount * seen) / subtotal);
    nets.set(basisPoints, amount - (upTo - shared));
    shared = upTo;
  }
  const delivery = toPaise(opts.delivery?.charge ?? 0);
  if (delivery > 0) {
    const basisPoints = Math.round(Number(opts.delivery!.taxRate) * 10_000);
    nets.set(basisPoints, (nets.get(basisPoints) ?? 0) + delivery);
  }
  const taxLines = [...nets].sort(([a], [b]) => a - b).map(([basisPoints, net]) => {
    // CGST and SGST must be equal, so round one half and double it.
    const half = opts.pricesIncludeTax
      ? Math.round((net * basisPoints) / (10_000 + basisPoints) / 2)
      : Math.round((net * basisPoints) / 20_000);
    return { basisPoints, taxable: opts.pricesIncludeTax ? net - 2 * half : net, half };
  });

  const taxable = taxLines.reduce((sum, l) => sum + l.taxable, 0);
  const tax = taxLines.reduce((sum, l) => sum + 2 * l.half, 0);
  const exact = taxable + tax;
  const total = opts.roundOff ? Math.round(exact / 100) * 100 : exact;
  return { subtotal, discount, delivery, taxable, tax, roundOff: total - exact, total, taxLines };
}
