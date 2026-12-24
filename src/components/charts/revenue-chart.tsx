"use client";

import { Bar } from "react-chartjs-2";
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Tooltip } from "chart.js";

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip);

export interface RevenueChartPoint {
  label: string;
  value: number;
}

export function RevenueChart({ data, valueLabel = "Revenue" }: { data: RevenueChartPoint[]; valueLabel?: string }) {
  return (
    <Bar
      data={{
        labels: data.map((d) => d.label),
        datasets: [
          {
            label: valueLabel,
            data: data.map((d) => d.value),
            backgroundColor: "#4f46e5",
            borderRadius: 4,
          },
        ],
      }}
      options={{
        responsive: true,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true } },
      }}
    />
  );
}
