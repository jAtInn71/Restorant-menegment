import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { platformCan, type PlatformPermission, type PlatformRole } from "@/lib/platform";

/** Guards every admin page and action. The role is read from the database on each request. */
export const requirePlatform = cache(async (permission: PlatformPermission) => {
  const session = await auth();
  if (!session?.user) redirect("/login?callbackUrl=/admin");
  const { user } = session;
  if (!user.platformRole) redirect("/restaurants");
  // These screens show every restaurant, so a password alone is never enough.
  if (!user.twoStep) redirect("/account");
  if (!platformCan(user.platformRole, permission)) redirect("/admin");
  return { id: user.id, role: user.platformRole as PlatformRole };
});
