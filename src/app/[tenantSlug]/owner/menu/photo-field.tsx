"use client";

import { ArrowUturnLeftIcon, CameraIcon, SparklesIcon } from "@heroicons/react/24/outline";
import { useEffect, useRef, useState } from "react";
import { improvePhoto, shrinkPhoto } from "@/app/[tenantSlug]/owner/menu/shrink-photo";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** The photo of a dish in the dish form: click or drop to choose, then improve, change or remove it. Sends `image` and `removeImage`. */
export function PhotoField({ current, error }: { current?: string | null; error?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [problem, setProblem] = useState<string>();
  /** The chosen photo as it was before "Improve photo". Null while the saved photo is shown. */
  const [chosen, setChosen] = useState<File | null>(null);
  const [improved, setImproved] = useState(false);
  const [busy, setBusy] = useState(false);
  const shown = preview ?? (removed ? null : current);

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  function put(file: File | null) {
    const files = new DataTransfer();
    if (file) files.items.add(file);
    input.current!.files = files.files;
    setPreview(file && URL.createObjectURL(file));
  }

  async function choose(file?: File) {
    if (!file || busy) return;
    setProblem(undefined);
    setBusy(true);
    try {
      const small = await shrinkPhoto(file);
      put(small);
      setChosen(small);
      setRemoved(false);
    } catch (err) {
      put(null);
      setChosen(null);
      setProblem((err as Error).message);
    }
    setImproved(false);
    setBusy(false);
  }

  async function improve() {
    setProblem(undefined);
    setBusy(true);
    try {
      let source: Blob | null = chosen;
      if (!source) {
        const saved = await fetch(current!);
        if (!saved.ok) throw new Error("The saved photo could not be loaded. Try again.");
        source = await saved.blob();
      }
      put(await improvePhoto(source));
      setImproved(true);
    } catch (err) {
      setProblem(err instanceof TypeError ? "The saved photo could not be loaded. Check the connection." : (err as Error).message);
    }
    setBusy(false);
  }

  return (
    <div>
      <p className="mb-1.5 text-sm font-medium text-slate-700">Photo of the dish</p>
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void choose(e.dataTransfer.files[0]);
        }}
        className={cn(
          "relative flex aspect-[4/3] w-full cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-[var(--radius-lg)] border-2 border-dashed bg-white p-4 text-center transition-colors hover:border-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
          dragging ? "border-accent bg-accent/5" : "border-slate-300",
          shown && "border-solid border-transparent",
          // Not `disabled` on the input: the form would then be sent without the photo.
          busy && "pointer-events-none opacity-70",
        )}
      >
        <input
          ref={input}
          name="image"
          type="file"
          accept="image/*"
          aria-label="Photo of the dish"
          onChange={(e) => void choose(e.target.files?.[0])}
          className="sr-only"
        />
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element -- a local preview, or a photo in the restaurant's own storage
          <img src={shown} alt="Dish preview" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <>
            <CameraIcon aria-hidden="true" className="h-9 w-9 text-accent" />
            <span className="text-sm font-medium text-slate-900">Add a photo</span>
            <span className="text-xs text-slate-500">Click to choose or take one, or drop a picture here</span>
          </>
        )}
      </label>
      {removed && <input type="hidden" name="removeImage" value="on" />}
      {shown && (
        <div className="mt-2 flex flex-wrap gap-2">
          {improved ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                put(chosen);
                setImproved(false);
              }}
            >
              <ArrowUturnLeftIcon aria-hidden="true" className="h-4 w-4" />
              Undo improve
            </Button>
          ) : (
            <Button type="button" size="sm" disabled={busy} onClick={() => void improve()}>
              <SparklesIcon aria-hidden="true" className="h-4 w-4" />
              {busy ? "Working..." : "Improve photo"}
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
            Change photo
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => {
              put(null);
              setChosen(null);
              setImproved(false);
              setRemoved(!!current);
            }}
          >
            Remove photo
          </Button>
        </div>
      )}
      {shown && (
        <p role="status" className="mt-2 text-xs text-slate-500">
          {improved
            ? "Light and colour are improved. Save the dish to keep it."
            : "Improve photo makes a dark or tinted photo brighter and cleaner. You can undo it."}
        </p>
      )}
      <FieldError>{problem ?? error}</FieldError>
    </div>
  );
}
