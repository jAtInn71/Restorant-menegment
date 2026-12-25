import { redirect } from "next/navigation";
import { LogoutButton } from "@/components/layout/logout-button";
import { OpenCompany, StartCard } from "@/app/supplier/start";
import { auth } from "@/lib/auth";

export default async function NewSupplierPage() {
  const session = await auth();
  if (!session?.user) redirect("/login?callbackUrl=/supplier/new");
  return (
    <StartCard title="Open a supplier account">
      <p>For companies that sell to restaurants. It is free. A restaurant that uses this app can then send you its orders.</p>
      <OpenCompany user={session.user} token={null} />
      {session.user.verified && <LogoutButton className="self-start" />}
    </StartCard>
  );
}
