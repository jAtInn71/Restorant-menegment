"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import { useText } from "@/components/language";
import type { ButtonProps } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormActionState } from "@/lib/action-state";
import { newRequestKey } from "@/lib/request-key";
import { submitWithoutReset } from "@/lib/submit-without-reset";
import { cn } from "@/lib/utils";

/**
 * A form around a server action: shows its errors, keeps what was typed when it
 * fails, clears when it succeeds, and survives a lost connection. Each form
 * carries a key that only changes after a success, so sending twice counts once.
 */
export function ActionForm({
  action,
  submit,
  children,
  confirm,
  className,
  successMessage,
  ...button
}: {
  action: (prev: FormActionState, formData: FormData) => Promise<FormActionState>;
  submit: ReactNode;
  children?: ReactNode;
  confirm?: string;
  successMessage?: string;
} & Pick<ButtonProps, "variant" | "size" | "className" | "disabled">) {
  const { any } = useText();
  const requestKey = useRef<string>(undefined);
  // `pending` disables the button only after a re-render, too late for a fast double tap.
  const busy = useRef(false);
  const [state, formAction, pending] = useActionState(
    async (prev: { result: FormActionState; round: number }, formData: FormData) => {
      requestKey.current ??= newRequestKey();
      formData.set("requestKey", requestKey.current);
      try {
        const result = await action(prev.result, formData);
        return { result, round: prev.round + (result?.ok ? 1 : 0) };
      } catch (err) {
        busy.current = false;
        unstable_rethrow(err);
        return { ...prev, result: { error: "This did not go through. Check the connection and try again." } };
      }
    },
    { result: undefined, round: 0 },
  );
  const { result, round } = state;
  useEffect(() => {
    busy.current = false;
    if (state.result?.ok) requestKey.current = undefined;
  }, [state]);
  const errors = [...new Set([result?.error, ...Object.values(result?.fieldErrors ?? {})].filter(Boolean))];

  return (
    <form
      onSubmit={(event) => {
        if (busy.current || (confirm && !window.confirm(confirm))) return event.preventDefault();
        busy.current = true;
        submitWithoutReset(formAction)(event);
      }}
      className={cn("flex flex-col gap-3", className)}
    >
      {children && (
        <div key={round} className="contents">
          {children}
        </div>
      )}
      {errors.length > 0 && (
        <div role="alert" className="text-sm text-red-600">
          {errors.map((error) => (
            <p key={error}>{any(error!)}</p>
          ))}
        </div>
      )}
      <div className="flex items-center gap-3">
        <SubmitButton pending={pending} {...button}>
          {submit}
        </SubmitButton>
        {successMessage && (
          <p role="status" className="text-sm text-emerald-700">
            {result?.ok && !pending && successMessage}
          </p>
        )}
      </div>
    </form>
  );
}
