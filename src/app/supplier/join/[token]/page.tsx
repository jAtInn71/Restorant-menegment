import { connectAction } from "@/app/supplier/actions";
import { LoginChoice, OpenCompany, StartCard } from "@/app/supplier/start";
import { ActionForm } from "@/components/ui/action-form";
import { DetailsPanel } from "@/components/ui/details-panel";
import { findConnectionInvite, LINK_DAYS } from "@/db/queries/supplier-connections";
import { getOrganizationsForUser } from "@/db/queries/supplier-organizations";
import { auth } from "@/lib/auth";

/** A restaurant's link for its supplier. Opening it changes nothing; the supplier has to press a button. */
export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [found, session] = await Promise.all([findConnectionInvite(token), auth()]);
  if (!found) {
    return (
      <StartCard title="Link not valid">
        <p>This link was already used, taken back, or is older than {LINK_DAYS} days. Ask the restaurant for a new one.</p>
      </StartCard>
    );
  }
  const companies = session?.user
    ? (await getOrganizationsForUser(session.user.id)).filter((c) => c.role === "owner" && !c.organization.suspendedAt)
    : [];
  return (
    <StartCard title={`Connect with ${found.restaurant}`}>
      <p>
        {found.restaurant} buys from <strong>{found.supplier.name}</strong> and wants to send you its orders here. You decide on each
        order: accept it, change it or reject it. It is free for suppliers.
      </p>
      {!session?.user ? (
        <LoginChoice back={`/supplier/join/${token}`} />
      ) : companies.length > 0 ? (
        <>
          {companies.map(({ organization }) => (
            <ActionForm
              key={organization.id}
              action={connectAction.bind(null, token, organization.id)}
              submit={`Connect as ${organization.name}`}
            />
          ))}
          <DetailsPanel label="Use another company">
            <OpenCompany user={session.user} token={token} />
          </DetailsPanel>
        </>
      ) : (
        <OpenCompany user={session.user} token={token} name={found.supplier.name} />
      )}
    </StartCard>
  );
}
