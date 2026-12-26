import type { ComponentType, SVGProps } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export interface StatCardProps {
  label: string;
  value: string | number;
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
  trend?: { value: string; positive?: boolean };
  className?: string;
}

export function StatCard({ label, value, icon: Icon, trend, className }: StatCardProps) {
  return (
    <Card className={cn("p-5", className)}>
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm text-slate-500">{label}</p>
          <p className="mt-1 font-display text-3xl font-semibold tracking-tight text-slate-900">{value}</p>
        </div>
        {Icon && (
          <div className="rounded-[var(--radius-md)] bg-accent/10 p-2 text-accent">
            <Icon className="h-5 w-5" />
          </div>
        )}
      </div>
      {trend && (
        <p className={cn("mt-2 text-xs font-medium", trend.positive ? "text-emerald-600" : "text-red-600")}>
          {trend.value}
        </p>
      )}
    </Card>
  );
}
