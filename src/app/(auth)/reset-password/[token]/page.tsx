import Link from "next/link";
import { resetPasswordAction } from "@/app/(auth)/actions";
import { DoneInstead } from "@/components/ui/done-instead";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { isLinkOpen } from "@/db/queries/users";

export default async function ResetPasswordPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const open = await isLinkOpen(token, "reset_password");
  return (
    <Card>
      <CardHeader>
        <CardTitle>{open ? "Choose a new password" : "This link does not work any more"}</CardTitle>
      </CardHeader>
      <CardContent>
        {open ? (
          <DoneInstead
            action={resetPasswordAction.bind(null, token)}
            submit="Save password"
            done={
              <>
                <p>Your new password is saved. All devices were logged out.</p>
                <Link href="/login" className={buttonVariants("primary", "md")}>
                  Log in
                </Link>
              </>
            }
          >
            <FormField label="New password" htmlFor="password">
              <Input id="password" name="password" type="password" required autoComplete="new-password" />
              <p className="mt-1 text-xs text-slate-500">At least 10 characters. A few words together work well.</p>
            </FormField>
          </DoneInstead>
        ) : (
          <div className="flex flex-col gap-3 text-sm text-slate-600">
            <p>It was already used, or it is older than 1 hour.</p>
            <Link href="/forgot-password" className={buttonVariants("primary", "md")}>
              Send a new link
            </Link>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
