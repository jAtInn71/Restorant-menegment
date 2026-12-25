import { joinCompanyAction } from "@/app/supplier/actions";
import { LoginChoice, StartCard } from "@/app/supplier/start";
import { LogoutButton } from "@/components/layout/logout-button";
import { ActionForm } from "@/components/ui/action-form";
import { findColleagueInvite } from "@/db/queries/supplier-organizations";
import { auth } from "@/lib/auth";

export default async function SupplierInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [found, session] = await Promise.all([findColleagueInvite(token), auth()]);
  if (!found) {
    return (
      <StartCard title="Invitation not valid">
        <p>This link was already used, cancelled, or is older than 7 days. Ask for a new one.</p>
      </StartCard>
    );
  }
  return (
    <StartCard title={`Join ${found.organization.name}`}>
      <p>
        You are invited to handle restaurant orders, using the email <strong>{found.invitation.email}</strong>.
      </p>
      {!session?.user ? (
        <LoginChoice back={`/supplier/invite/${token}`} />
      ) : session.user.email === found.invitation.email ? (
        <ActionForm action={joinCompanyAction.bind(null, token)} submit="Join the team" />
      ) : (
        <>
          <p>You are logged in with another account. Log out, then open this link again with the invited email.</p>
          <LogoutButton className="self-start" />
        </>
      )}
    </StartCard>
  );
}
