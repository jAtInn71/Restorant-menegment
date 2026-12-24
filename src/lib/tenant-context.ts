import { cache } from "react";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { tenants, memberships } from "@/db/schema";
import { auth } from "@/lib/auth";

export type TenantRole = "owner" | "manager" | "customer";
export type Tenant = typeof tenants.$inferSelect;

export const getTenantBySlug = cache(async (slug: string): Promise<Tenant | null> => {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, slug)).limit(1);
  return tenant && tenant.isActive ? tenant : null;
});

export const getTenantContext = cache(async (slug: string) => {
  const tenant = await getTenantBySlug(slug);
  if (!tenant) return { tenant: null, role: null as TenantRole | null, userId: null as string | null };

  const session = await auth();
  const userId = session?.user?.id ?? null;
  if (!userId) return { tenant, role: null, userId: null };

  const [membership] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.tenantId, tenant.id)))
    .limit(1);

  return { tenant, role: (membership?.role as TenantRole | undefined) ?? null, userId };
});

/**
 * For use at the top of tenant-scoped Server Components/Actions that require
 * a specific role. Redirects to login if unauthenticated, 404s on unknown
 * tenant, and redirects home if the user lacks the required role — never
 * silently proceeds, since a missed check here is a cross-tenant data leak.
 */
export async function requireTenantRole(slug: string, allowedRoles: TenantRole[]) {
  const ctx = await getTenantContext(slug);
  if (!ctx.tenant) notFound();
  if (!ctx.userId) redirect(`/login?callbackUrl=/${slug}`);
  if (!ctx.role || !allowedRoles.includes(ctx.role)) redirect(`/${slug}`);
  return ctx as { tenant: Tenant; role: TenantRole; userId: string };
}
