import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { LogoutButton } from "@/components/layout/logout-button";
import { ActionForm } from "@/components/ui/action-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { db } from "@/db";
import { acceptInvitation, findInvitation } from "@/db/queries/invitations";
import { users } from "@/db/schema";
import type { FormActionState } from "@/lib/action-state";
import { auth } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/permissions";
import { runAction } from "@/lib/run-action";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [found, session] = await Promise.all([findInvitation(token), auth()]);
  const userId = session?.user?.id;
  const [user] = userId ? await db.select().from(users).where(eq(users.id, userId)) : [];
  const here = encodeURIComponent(`/invite/${token}`);

  async function accept(): Promise<FormActionState> {
    "use server";
    const current = (await auth())?.user?.id;
    if (!current) redirect(`/login?callbackUrl=${here}`);
    const result = await runAction(() => acceptInvitation(token, current));
    if (result.error || !found) return result;
    redirect(`/${found.tenant.slug}`);
  }

  return (
    <div className="flex min-h-screen flex-1 items-center justify-center bg-slate-50 px-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>{found ? `Join ${found.tenant.name}` : "Invitation not valid"}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm text-slate-600">
          {!found ? (
            <p>This link was already used, cancelled, or is older than 7 days. Ask the owner for a new one.</p>
          ) : (
            <>
              <p>
                You are invited as <strong>{ROLE_LABELS[found.invitation.role]}</strong>, using the email{" "}
                <strong>{found.invitation.email}</strong>.
              </p>
              {!user ? (
                <div className="flex flex-col gap-2">
                  <Link href={`/signup?callbackUrl=${here}`} className={buttonVariants("primary", "md")}>
                    Create an account
                  </Link>
                  <Link href={`/login?callbackUrl=${here}`} className={buttonVariants("outline", "md")}>
                    I already have an account
                  </Link>
                </div>
              ) : user.email === found.invitation.email ? (
                <ActionForm action={accept} submit="Join the team" />
              ) : (
                <>
                  <p>You are logged in as {user.email}. Log out, then open this link again with the invited email.</p>
                  <LogoutButton className="self-start" />
                </>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
