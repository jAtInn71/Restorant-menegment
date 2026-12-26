"use client";

import { BarElement, CategoryScale, Chart as ChartJS, LinearScale, Tooltip } from "chart.js";
import { Bar } from "react-chartjs-2";
import { formatCurrency } from "@/lib/format";

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip);

export interface BarSeries {
  name: string;
  color: string;
  values: number[];
}

/** Money per day. Every chart also has its numbers as a table for screen readers. */
export function BarChart({ title, labels, series, currency = "INR", height = 240 }: { title: string; labels: string[]; series: BarSeries[]; currency?: string; height?: number }) {
  const compact = new Intl.NumberFormat("en-IN", { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 });
  return (
    <figure>
      {series.length > 1 && (
        <figcaption className="mb-2 flex gap-4 text-sm text-slate-700">
          {series.map((s) => (
            <span key={s.name} className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
              {s.name}
            </span>
          ))}
        </figcaption>
      )}
      <div style={{ height }} aria-hidden="true">
        <Bar
          data={{
            labels,
            datasets: series.map((s) => ({
              label: s.name,
              data: s.values,
              backgroundColor: s.color,
              borderRadius: 4,
              maxBarThickness: 24,
              categoryPercentage: 0.7,
              barPercentage: 0.9,
            })),
          }}
          options={{
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: "index", intersect: false },
            plugins: {
              legend: { display: false },
              tooltip: {
                backgroundColor: "#0f1f1a",
                padding: 10,
                cornerRadius: 8,
                displayColors: series.length > 1,
                callbacks: { label: (item) => ` ${item.dataset.label}: ${formatCurrency(item.parsed.y ?? 0, currency)}` },
              },
            },
            scales: {
              x: { grid: { display: false }, border: { color: "#e5dacd" }, ticks: { color: "#57534e", maxRotation: 0, autoSkipPadding: 12 } },
              y: {
                beginAtZero: true,
                border: { display: false },
                grid: { color: "#f0e8de" },
                ticks: { color: "#57534e", maxTicksLimit: 5, callback: (value) => compact.format(Number(value)) },
              },
            },
          }}
        />
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th>Day</th>
            {series.map((s) => (
              <th key={s.name}>{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((label, i) => (
            <tr key={i}>
              <th>{label}</th>
              {series.map((s) => (
                <td key={s.name}>{formatCurrency(s.values[i], currency)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
