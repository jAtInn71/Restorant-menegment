"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function QuantityStepper({
  quantity,
  onChange,
  className,
}: {
  quantity: number;
  onChange: (next: number) => void;
  className?: string;
}) {
  return (
    <div className={cn("inline-flex items-center gap-3", className)}>
      <Button type="button" variant="outline" size="sm" className="h-9 w-9 rounded-full p-0" aria-label="One less" onClick={() => onChange(quantity - 1)}>
        −
      </Button>
      <span className="w-6 text-center text-sm font-medium">{quantity}</span>
      <Button type="button" variant="outline" size="sm" className="h-9 w-9 rounded-full p-0" aria-label="One more" onClick={() => onChange(quantity + 1)}>
        +
      </Button>
    </div>
  );
}
