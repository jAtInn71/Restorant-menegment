import { redirect } from "next/navigation";
import { getOrganizationsForUser } from "@/db/queries/supplier-organizations";
import { auth } from "@/lib/auth";

/** Short address for suppliers: opens their company, or the list when there is a choice. */
export default async function SupplierStartPage() {
  const session = await auth();
  if (!session?.user) redirect("/login?callbackUrl=/supplier");
  const mine = await getOrganizationsForUser(session.user.id);
  if (mine.length === 0) redirect("/supplier/new");
  redirect(mine.length === 1 && !mine[0].organization.suspendedAt ? `/supplier/${mine[0].organization.id}` : "/restaurants");
}
