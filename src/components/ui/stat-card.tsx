import { ArrowDownIcon, ArrowUpIcon } from "@heroicons/react/20/solid";
import type { ComponentType, SVGProps } from "react";
import { Sparkline } from "@/components/charts/sparkline";
import { cn } from "@/lib/utils";

export interface StatCardProps {
  label: string;
  value: string | number;
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
  /** Change against an earlier time. `good` is whether that is welcome. */
  trend?: { percent: number; good: boolean; against: string };
  /** The last days, oldest first. */
  days?: number[];
  /** Left out, cards next to each other take turns. */
  tone?: "green" | "orange" | "purple" | "gold" | "red";
  className?: string;
}

export function StatCard({ label, value, icon: Icon, trend, days, tone, className }: StatCardProps) {
  const Arrow = trend && trend.percent < 0 ? ArrowDownIcon : ArrowUpIcon;
  return (
    <div data-tone={tone} className={cn("stat-card card-shadow relative rounded-[var(--radius-lg)] border border-[var(--tone)]/15 p-4 sm:p-5", className)}>
      {Icon && (
        <span className="mb-3 flex h-9 w-9 items-center justify-center rounded-full bg-[var(--tone)]/15 text-[var(--tone)]">
          <Icon aria-hidden="true" className="h-5 w-5" />
        </span>
      )}
      <p className="text-2xl font-bold tracking-tight text-slate-900">{value}</p>
      <p className="mt-0.5 text-sm text-slate-700">{label}</p>
      {trend && (
        <p className="mt-1.5 flex flex-wrap items-center gap-x-1 text-xs text-slate-600">
          <span className={cn("inline-flex items-center gap-0.5 font-semibold", trend.good ? "text-emerald-800" : "text-red-700")}>
            <Arrow aria-hidden="true" className="h-3.5 w-3.5" />
            <span className="sr-only">{trend.percent < 0 ? "down" : "up"} </span>
            {Math.abs(trend.percent)}%
          </span>
          {trend.against}
        </p>
      )}
      {days && days.some((n) => n > 0) && <Sparkline points={days} className="absolute top-4 right-4 h-12 w-24 text-[var(--tone)]" />}
    </div>
  );
}
