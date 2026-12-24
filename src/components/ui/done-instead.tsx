"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { ActionForm } from "@/components/ui/action-form";

/** A form that is replaced by a message once it worked, for things that can be done only once. */
export function DoneInstead({ action, done, ...form }: ComponentProps<typeof ActionForm> & { done: ReactNode }) {
  const [finished, setFinished] = useState(false);
  if (finished) {
    return (
      <div role="status" className="flex flex-col gap-3 text-sm text-slate-600">
        {done}
      </div>
    );
  }
  return (
    <ActionForm
      {...form}
      action={async (prev, formData) => {
        const result = await action(prev, formData);
        if (result?.ok) setFinished(true);
        return result;
      }}
    />
  );
}
