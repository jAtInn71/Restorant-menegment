"use client";

import { MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import { useEffect, useRef } from "react";

/** Finds an order from any staff screen. Ctrl+K or Cmd+K jumps to it. */
export function OrderSearch({ action }: { action: string }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <form action={action} role="search" className="relative w-full max-w-sm">
      <MagnifyingGlassIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
      <input
        ref={input}
        type="search"
        name="q"
        required
        maxLength={60}
        aria-label="Search orders by number, table, guest or phone"
        placeholder="Search order, table, guest or phone (⌘K)"
        className="h-10 w-full rounded-full border border-transparent bg-white pr-4 pl-10 text-sm shadow-sm placeholder:text-slate-500 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
      />
    </form>
  );
}
