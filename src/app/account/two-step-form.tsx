"use client";

import { useRouter } from "next/navigation";
import { useActionState } from "react";
import { enableTwoStepAction } from "@/app/account/actions";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { submitWithoutReset } from "@/lib/submit-without-reset";

export function TwoStepForm({ qr, secret }: { qr: string; secret: string }) {
  const [state, formAction, pending] = useActionState(enableTwoStepAction, undefined);
  const router = useRouter();

  if (state?.codes) {
    return (
      <div className="flex flex-col gap-3 text-sm">
        <p className="rounded-[var(--radius-md)] bg-emerald-50 p-3 text-emerald-900">Two-step login is on.</p>
        <p>
          <strong>Write these recovery codes down and keep them safe.</strong> Each one lets you in once if you lose your
          phone. They are shown only now.
        </p>
        <ul className="grid grid-cols-2 gap-1 rounded-[var(--radius-md)] bg-slate-100 p-3 font-mono">
          {state.codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
        <Button type="button" className="self-start" onClick={() => router.refresh()}>
          I have written them down
        </Button>
      </div>
    );
  }
  return (
    <form onSubmit={submitWithoutReset(formAction)} className="flex flex-col gap-3 text-sm">
      <ol className="flex list-decimal flex-col gap-3 pl-5">
        <li>Install an authenticator app on your phone, for example Google Authenticator.</li>
        <li>
          Scan this picture with the app.
          {/* Made on our own server from the secret, not from anything a visitor typed. */}
          <div className="mt-2 w-44 rounded-[var(--radius-md)] border border-slate-200 bg-white p-2" dangerouslySetInnerHTML={{ __html: qr }} />
          <p className="mt-1 text-xs text-slate-500">
            Cannot scan? Type this key: <span className="font-mono break-all">{secret}</span>
          </p>
        </li>
        <li>
          <FormField label="Type the 6-digit code the app shows" htmlFor="code" error={state?.error}>
            <Input id="code" name="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="w-40" />
          </FormField>
        </li>
      </ol>
      <SubmitButton pending={pending} className="self-start">
        Switch on
      </SubmitButton>
    </form>
  );
}
