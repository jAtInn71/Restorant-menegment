"use client";

import { useState } from "react";
import { RevenueChart, type RevenueChartPoint } from "@/components/charts/revenue-chart";
import { Card } from "@/components/ui/card";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";

const RANGES = [7, 30, 90];

/** `data` holds every one of the last 90 days, oldest first. */
export function SalesCard({ data, currency }: { data: RevenueChartPoint[]; currency: string }) {
  const [days, setDays] = useState(7);
  const shown = data.slice(-days);
  return (
    <Card className="flex flex-col gap-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">Sales</h2>
        <div role="group" aria-label="Days shown" className="flex rounded-full bg-plum/10 p-0.5">
          {RANGES.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={n === days}
              onClick={() => setDays(n)}
              className={cn("rounded-full px-3 py-1 text-xs font-semibold", n === days ? "bg-plum text-white" : "text-slate-700 hover:text-plum")}
            >
              {n} days
            </button>
          ))}
        </div>
      </div>
      <p className="text-sm text-slate-600">
        <strong className="text-lg text-slate-900">{formatCurrency(shown.reduce((sum, d) => sum + d.value, 0), currency)}</strong> received
      </p>
      <RevenueChart data={shown} currency={currency} height={300} />
    </Card>
  );
}
