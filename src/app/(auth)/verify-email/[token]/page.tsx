import Link from "next/link";
import { verifyEmailAction } from "@/app/(auth)/actions";
import { DoneInstead } from "@/components/ui/done-instead";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isLinkOpen } from "@/db/queries/users";

/** Asks for a click, because some mail programs open every link by themselves. */
export default async function VerifyEmailPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const next = (
    <Link href="/onboarding" className={buttonVariants("primary", "md")}>
      Continue
    </Link>
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>Confirm your email</CardTitle>
      </CardHeader>
      <CardContent>
        {(await isLinkOpen(token, "verify_email")) ? (
          <DoneInstead
            action={verifyEmailAction.bind(null, token)}
            submit="Yes, this is my email"
            done={
              <>
                <p>Thank you. Your email is confirmed.</p>
                {next}
              </>
            }
          />
        ) : (
          <div className="flex flex-col gap-3 text-sm text-slate-600">
            <p>This link was already used or is older than 2 days. If your email is not confirmed yet, you can ask for a new link on the next page.</p>
            {next}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
