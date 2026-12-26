import { cn } from "@/lib/utils";

/** The square with a dot that food in India carries: green for vegetarian, red for the rest. */
export function VegMark({ isVeg, className }: { isVeg: boolean; className?: string }) {
  const color = isVeg ? "border-emerald-700" : "border-red-700";
  return (
    <span role="img" aria-label={isVeg ? "Veg" : "Non-veg"} className={cn("inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border-2 bg-white", color, className)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", isVeg ? "bg-emerald-700" : "bg-red-700")} />
    </span>
  );
}
