import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface DataTableColumn<T> {
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  className?: string;
}

export function DataTable<T>({ columns, rows, rowKey, className }: DataTableProps<T>) {
  return (
    <div className={cn("card-shadow overflow-x-auto rounded-[var(--radius-lg)] border border-[#efe6dc] bg-white", className)}>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[#efe6dc] bg-[#faf6f1] text-left text-xs font-medium text-slate-600">
            {columns.map((col, i) => (
              <th key={i} className={cn("px-4 py-3", col.className)}>
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={rowKey(row)} className="hover:bg-[#fdfaf6]">
              {columns.map((col, i) => (
                <td key={i} className={cn("px-4 py-3 text-slate-700", col.className)}>
                  {col.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
