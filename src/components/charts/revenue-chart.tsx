"use client";

import { BarChart } from "@/components/charts/bar-chart";

/** Leaf green, the colour of money coming in on every screen. */
export const SALES_COLOR = "#1f7a4d";

export interface RevenueChartPoint {
  label: string;
  value: number;
}

export function RevenueChart({ data, currency, height }: { data: RevenueChartPoint[]; currency?: string; height?: number }) {
  return (
    <BarChart
      title="Money received per day"
      labels={data.map((d) => d.label)}
      series={[{ name: "Received", color: SALES_COLOR, values: data.map((d) => d.value) }]}
      currency={currency}
      height={height}
    />
  );
}
