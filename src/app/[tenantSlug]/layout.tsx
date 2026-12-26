import type { CSSProperties, ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { isOnTeam } from "@/db/queries/memberships";
import { auth } from "@/lib/auth";
import { findTenant, getTenantBySlug } from "@/lib/tenant-context";
import { DEFAULT_BRAND_COLOR, getContrastColor } from "@/lib/utils";

export default async function TenantLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const tenant = await getTenantBySlug(tenantSlug);
  if (!tenant) {
    // The team of a restaurant that is switched off gets to read why.
    const [closed, session] = [await findTenant(tenantSlug), await auth()];
    if (closed && session?.user && (await isOnTeam(closed.id, session.user.id))) redirect("/restaurants");
    notFound();
  }

  const accent = tenant.brandColor || DEFAULT_BRAND_COLOR;
  const style = {
    "--tenant-accent": accent,
    "--tenant-accent-foreground": getContrastColor(accent),
  } as CSSProperties;

  return (
    <div style={style} className="flex flex-1 flex-col">
      {children}
    </div>
  );
}
