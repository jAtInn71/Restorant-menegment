import Link from "next/link";
import { forgotPasswordAction } from "@/app/(auth)/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

export default function ForgotPasswordPage() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Forgot your password?</CardTitle>
        <CardDescription>Enter your email. We send you a link to choose a new one.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ActionForm
          action={forgotPasswordAction}
          submit="Send link"
          successMessage="If there is an account with this email, the link is on its way. It works for 1 hour."
        >
          <FormField label="Email" htmlFor="email">
            <Input id="email" name="email" type="email" required autoComplete="email" />
          </FormField>
        </ActionForm>
        <Link href="/login" className="text-sm font-medium text-accent">
          Back to log in
        </Link>
      </CardContent>
    </Card>
  );
}
