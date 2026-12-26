"use client";

import { CameraIcon } from "@heroicons/react/24/outline";
import { useState, useTransition } from "react";
import { changePhoto } from "@/app/[tenantSlug]/owner/menu/actions";
import { shrinkPhoto } from "@/app/[tenantSlug]/owner/menu/shrink-photo";
import { cn } from "@/lib/utils";

/** The photo on a dish card. A click replaces it without opening the dish. */
export function QuickPhoto({ tenantSlug, itemId, name, src }: { tenantSlug: string; itemId: string; name: string; src: string | null }) {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function choose(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    setError(undefined);
    startTransition(async () => {
      try {
        const data = new FormData();
        data.set("image", await shrinkPhoto(file));
        setError((await changePhoto(tenantSlug, itemId, data))?.error);
      } catch (err) {
        setError(err instanceof Error ? err.message : "The photo was not saved. Try again.");
      }
    });
  }

  return (
    <div>
      <label
        title={src ? "Change photo" : "Add photo"}
        className={cn(
          "group relative flex aspect-[4/3] w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[var(--radius-md)] text-xs font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
          !src && "border-2 border-dashed border-slate-300 text-slate-600 hover:border-accent hover:text-accent",
        )}
      >
        <input
          type="file"
          accept="image/*"
          disabled={pending}
          aria-label={`${src ? "Change" : "Add"} photo of ${name}`}
          onChange={(e) => choose(e.target)}
          className="sr-only"
        />
        {/* eslint-disable-next-line @next/next/no-img-element -- photos live in the restaurant's own storage */}
        {src && <img src={src} alt="" className="absolute inset-0 h-full w-full object-cover" />}
        <span
          className={cn(
            "flex flex-col items-center justify-center gap-0.5",
            src && "absolute inset-0 bg-slate-900/60 text-white transition-opacity group-hover:opacity-100",
            src && !pending && "opacity-0 group-has-focus-visible:opacity-100",
          )}
        >
          <CameraIcon aria-hidden="true" className="h-5 w-5" />
          {pending ? "Saving..." : src ? "Change" : "Add photo"}
        </span>
      </label>
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
