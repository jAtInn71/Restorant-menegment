import Link from "next/link";
import { cn } from "@/lib/utils";

export type FloorTable = { id: string; name: string; seats: number; status: "available" | "occupied" | "reserved" | "cleaning"; href: string };

const LOOK: Record<FloorTable["status"], { label: string; top: string; dot: string }> = {
  occupied: { label: "Occupied", top: "bg-leaf text-white ring-[#bfe3cd]", dot: "bg-leaf" },
  available: { label: "Free", top: "bg-white text-[#14523b] ring-white/50", dot: "border-2 border-leaf bg-white" },
  reserved: { label: "Reserved", top: "bg-[#f6a35f] text-[#3b1a02] ring-[#fde0c6]", dot: "bg-[#e8823a]" },
  cleaning: { label: "Cleaning", top: "bg-slate-300 text-slate-800 ring-slate-200", dot: "bg-slate-400" },
};

const Chair = ({ className }: { className: string }) => (
  <span aria-hidden="true" className={cn("absolute rounded-[5px] bg-[#ecdcc7] shadow-[0_1px_2px_rgb(40_20_0/0.45)]", className)} />
);

/** The tables of one outlet seen from above. A click opens the table's order, or starts one. */
export function FloorPlan({ tables }: { tables: FloorTable[] }) {
  return (
    <div className="flex h-full flex-col gap-3">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
        {(Object.keys(LOOK) as FloorTable["status"][])
          .filter((status) => status !== "cleaning" || tables.some((t) => t.status === "cleaning"))
          .map((status) => (
            <li key={status} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={cn("h-2.5 w-2.5 rounded-full", LOOK[status].dot)} />
              {LOOK[status].label} ({tables.filter((t) => t.status === status).length})
            </li>
          ))}
      </ul>
      <ul className="wood-floor relative grid max-h-[30rem] flex-1 auto-rows-min content-around justify-items-center gap-x-2 gap-y-5 overflow-x-hidden overflow-y-auto rounded-[var(--radius-md)] border-4 border-[#4a3423] px-3 py-6 [grid-template-columns:repeat(auto-fill,minmax(5.25rem,1fr))]">
        {tables.map((table) => {
          const long = table.seats > 4;
          return (
            <li key={table.id} className={cn("relative flex items-center justify-center", long ? "col-span-2 h-20 w-40" : "h-20 w-20")}>
              {long ? (
                <>
                  {["left-6", "left-[4.25rem]", "right-6"].map((x) => (
                    <span key={x}>
                      <Chair className={cn("top-0.5 h-3.5 w-6", x)} />
                      <Chair className={cn("bottom-0.5 h-3.5 w-6", x)} />
                    </span>
                  ))}
                </>
              ) : (
                <>
                  <Chair className="top-0 left-1/2 h-3.5 w-7 -translate-x-1/2" />
                  <Chair className="bottom-0 left-1/2 h-3.5 w-7 -translate-x-1/2" />
                  {table.seats > 2 && (
                    <>
                      <Chair className="top-1/2 left-0 h-7 w-3.5 -translate-y-1/2" />
                      <Chair className="top-1/2 right-0 h-7 w-3.5 -translate-y-1/2" />
                    </>
                  )}
                </>
              )}
              <Link
                href={table.href}
                title={`${table.name}: ${LOOK[table.status].label.toLowerCase()}, ${table.seats} seats`}
                aria-label={`${table.name}, ${LOOK[table.status].label.toLowerCase()}, ${table.seats} seats`}
                className={cn(
                  "relative flex items-center justify-center overflow-hidden px-1 text-sm font-bold shadow-lg ring-4 transition-transform hover:scale-105 focus-visible:outline-white",
                  long ? "h-12 w-36 rounded-xl" : "h-14 w-14 rounded-full",
                  LOOK[table.status].top,
                )}
              >
                <span className="truncate">{table.name.replace(/^table\s*/i, "T")}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
