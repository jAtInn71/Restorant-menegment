"use client";

import { useFormStatus } from "react-dom";
import { Button, type ButtonProps } from "@/components/ui/button";

export function SubmitButton({
  children,
  disabled,
  pending: pendingProp = false,
  ...props
}: ButtonProps & { pending?: boolean }) {
  const status = useFormStatus();
  const pending = pendingProp || status.pending;
  return (
    <Button type="submit" disabled={pending || disabled} {...props}>
      {pending ? "Please wait..." : children}
    </Button>
  );
}
