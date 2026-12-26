"use client";

import { useState } from "react";
import { Bar } from "react-chartjs-2";
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Tooltip } from "chart.js";
import { DEFAULT_BRAND_COLOR } from "@/lib/utils";

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip);

export interface RevenueChartPoint {
  label: string;
  value: number;
}

export function RevenueChart({ data, valueLabel = "Revenue" }: { data: RevenueChartPoint[]; valueLabel?: string }) {
  // A canvas cannot use CSS variables, so read the restaurant's colour once it is on the page.
  const [color, setColor] = useState(DEFAULT_BRAND_COLOR);
  return (
    <div
      ref={(el) => {
        if (el) setColor(getComputedStyle(el).getPropertyValue("--tenant-accent").trim() || DEFAULT_BRAND_COLOR);
      }}
    >
      <Bar
        data={{
          labels: data.map((d) => d.label),
          datasets: [
            {
              label: valueLabel,
              data: data.map((d) => d.value),
              backgroundColor: color,
              borderRadius: 6,
            },
          ],
        }}
        options={{
          responsive: true,
          plugins: { legend: { display: false } },
          scales: { x: { grid: { display: false } }, y: { beginAtZero: true } },
        }}
      />
    </div>
  );
}
