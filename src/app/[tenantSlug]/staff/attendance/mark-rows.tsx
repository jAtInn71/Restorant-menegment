"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ATTENDANCE_LABELS, ATTENDANCE_STATUSES } from "@/lib/payroll";

type Row = { id: string; name: string; job: string | null; byHour: boolean; status: string; minutes: number | null; clock: string | null };
const asHours = (minutes: number | null) => (minutes === null ? "" : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`);

/** One line per person. The three fields are sent as lists in the same order. */
export function MarkRows({ rows }: { rows: Row[] }) {
  const [status, setStatus] = useState(() => Object.fromEntries(rows.map((r) => [r.id, r.status])));
  const open = rows.filter((r) => !status[r.id]);
  return (
    <div className="card-shadow divide-y divide-slate-100 rounded-[var(--radius-lg)] border border-slate-200 bg-white">
      {open.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm text-slate-600">
          <p>{open.length} not marked yet</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setStatus((prev) => ({ ...prev, ...Object.fromEntries(open.map((r) => [r.id, "present"])) }))}
          >
            Mark them present
          </Button>
        </div>
      )}
      {rows.map((r) => (
        <div key={r.id} className="grid grid-cols-2 items-center gap-2 px-4 py-3 sm:grid-cols-[1fr_10rem_10rem]">
          <input type="hidden" name="employeeId" value={r.id} />
          <div className="col-span-2 min-w-0 sm:col-span-1">
            <p className="font-medium text-slate-900">{r.name}</p>
            <p className="text-xs text-slate-500">{[r.job, r.clock].filter(Boolean).join(" · ")}</p>
          </div>
          <Select
            name="status"
            aria-label={`${r.name}: attendance`}
            value={status[r.id]}
            onChange={(e) => setStatus((prev) => ({ ...prev, [r.id]: e.target.value }))}
          >
            <option value="">Not marked</option>
            {ATTENDANCE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {ATTENDANCE_LABELS[s]}
              </option>
            ))}
          </Select>
          <Input name="hours" aria-label={`${r.name}: hours`} placeholder={r.byHour ? "Hours (needed)" : "Hours"} defaultValue={asHours(r.minutes)} />
        </div>
      ))}
    </div>
  );
}
