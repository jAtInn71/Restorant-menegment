"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Editable name-and-price rows, submitted together as JSON in one field. */
export function OptionRows({
  name,
  initial,
  addLabel,
  minRows = 0,
}: {
  name: string;
  initial: { id?: string; name: string; price: string }[];
  addLabel: string;
  minRows?: number;
}) {
  const [rows, setRows] = useState(() => {
    const start = initial.map((row, id) => ({ id, savedId: row.id, name: row.name, price: String(Number(row.price)) }));
    while (start.length < minRows) start.push({ id: start.length, savedId: undefined, name: "", price: "0" });
    return start;
  });
  const [nextId, setNextId] = useState(rows.length);
  const edit = (id: number, change: { name?: string; price?: string }) =>
    setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...change } : row)));

  return (
    <div className="flex flex-col gap-2">
      <input type="hidden" name={name} value={JSON.stringify(rows.map((r) => ({ id: r.savedId, name: r.name, price: r.price })))} />
      {rows.map((row) => (
        <div key={row.id} className="flex gap-2">
          <Input
            aria-label="Name"
            placeholder="Name"
            value={row.name}
            onChange={(e) => edit(row.id, { name: e.target.value })}
          />
          <Input
            aria-label="Price"
            placeholder="Price"
            inputMode="decimal"
            value={row.price}
            onChange={(e) => edit(row.id, { price: e.target.value })}
            className="w-28 shrink-0"
          />
          <Button
            type="button"
            variant="ghost"
            aria-label={`Remove ${row.name || "row"}`}
            onClick={() => setRows((prev) => prev.filter((r) => r.id !== row.id))}
          >
            ×
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => {
          setRows((prev) => [...prev, { id: nextId, savedId: undefined, name: "", price: "" }]);
          setNextId(nextId + 1);
        }}
      >
        {addLabel}
      </Button>
    </div>
  );
}
