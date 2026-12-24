import type { ReactNode } from "react";

/** A less common action, folded away until it is needed. */
export function DetailsPanel({ label, open, children }: { label: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group rounded-[var(--radius-md)] border border-slate-200 bg-white">
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">{label}</summary>
      <div className="border-t border-slate-200 p-3">{children}</div>
    </details>
  );
}
