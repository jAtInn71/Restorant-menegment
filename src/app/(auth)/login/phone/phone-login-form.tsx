"use client";

import { useActionState, useState } from "react";
import { phoneLoginAction, sendCodeAction } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { submitWithoutReset } from "@/lib/submit-without-reset";

export function PhoneLoginForm({ callbackUrl = "" }: { callbackUrl?: string }) {
  const [phone, setPhone] = useState("");
  // The number the last code went to; changing the number starts over.
  const [sentTo, setSentTo] = useState<string>();
  const [sent, send, sending] = useActionState(async (prev: Awaited<ReturnType<typeof sendCodeAction>>, data: FormData) => {
    const result = await sendCodeAction(prev, data);
    if (result?.ok) setSentTo(data.get("phone")!.toString());
    return result;
  }, undefined);
  const [login, enter, entering] = useActionState(phoneLoginAction, undefined);
  const waiting = sentTo === phone && phone !== "";
  const error = (form: typeof sent) =>
    form?.error && (
      <p role="alert" className="text-sm text-red-600">
        {form.error}
      </p>
    );

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={submitWithoutReset(send)} className="flex flex-col gap-4">
        <input type="hidden" name="callbackUrl" value={callbackUrl} />
        <FormField label="Phone number" htmlFor="phone" error={sent?.fieldErrors?.phone}>
          <Input
            id="phone"
            name="phone"
            type="tel"
            required
            autoComplete="tel-national"
            placeholder="9876543210"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </FormField>
        {error(sent)}
        {waiting ? (
          <Button type="submit" variant="ghost" size="sm" disabled={sending} className="self-start">
            {sending ? "Sending..." : "Send a new code"}
          </Button>
        ) : (
          <SubmitButton pending={sending} className="w-full">
            Send code
          </SubmitButton>
        )}
      </form>
      {waiting && (
        <form onSubmit={submitWithoutReset(enter)} className="flex flex-col gap-4">
          <input type="hidden" name="callbackUrl" value={callbackUrl} />
          <input type="hidden" name="phone" value={phone} />
          <FormField label="6-digit code" htmlFor="code" error={login?.fieldErrors?.code}>
            <Input id="code" name="code" required autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} />
            <p className="mt-1 text-xs text-slate-500">It works for 10 minutes.</p>
          </FormField>
          {error(login)}
          <SubmitButton pending={entering} className="w-full">
            Log in
          </SubmitButton>
        </form>
      )}
    </div>
  );
}
