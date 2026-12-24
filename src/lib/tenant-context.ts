import { cache } from "react";
import { cookies } from "next/headers";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { tenants, memberships } from "@/db/schema";
import { getStaffOutlets } from "@/db/queries/outlets";
import { getSupportSession } from "@/db/queries/support";
import { getAccount } from "@/db/queries/subscriptions";
import { auth } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { can, isStaffRole, moduleFor, staffHome, type Permission, type TenantRole } from "@/lib/permissions";

export type { TenantRole };
export type Tenant = typeof tenants.$inferSelect;

/** Any restaurant, also a suspended or closed one. Only for telling its own team why it is closed. */
export const findTenant = cache(async (slug: string): Promise<Tenant | null> => {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, slug)).limit(1);
  return tenant ?? null;
});

export const getTenantBySlug = cache(async (slug: string): Promise<Tenant | null> => {
  const tenant = await findTenant(slug);
  return tenant && !tenant.suspendedAt && !tenant.closedAt ? tenant : null;
});

export const getTenantAccount = cache((tenantId: string) => getAccount(tenantId));

export const getTenantContext = cache(async (slug: string) => {
  const nobody = { role: null as TenantRole | null, userId: null as string | null, support: null };
  const tenant = await getTenantBySlug(slug);
  if (!tenant) return { tenant: null, ...nobody };

  const session = await auth();
  const userId = session?.user?.id ?? null;
  if (!userId) return { tenant, ...nobody };

  const [membership] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.tenantId, tenant.id)))
    .limit(1);
  const role = (membership?.role as TenantRole | undefined) ?? null;
  if (!isStaffRole(role) && session?.user.platformRole && session.user.twoStep) {
    const support = await getSupportSession(userId, tenant.id);
    if (support) return { tenant, role: "owner" as TenantRole, userId, support };
  }
  return { tenant, role, userId, support: null };
});

/**
 * Guards every staff page. Looks the role up in the database each time, so
 * removing someone takes effect at once, and resolves the outlet they are
 * working at. Pass null to allow any staff member. Actions that change
 * something must use requireChange or requireOutlet instead.
 */
export const requirePermission = cache(async (slug: string, permission: Permission | null) => {
  const ctx = await getTenantContext(slug);
  if (!ctx.tenant) notFound();
  const { tenant, role, userId, support } = ctx;
  if (!userId) redirect(`/login?callbackUrl=/${slug}`);
  if (!isStaffRole(role)) redirect(`/${slug}/menu`);

  const outlets = await getStaffOutlets(tenant.id, userId, role);
  if (outlets.length === 0) redirect(`/${slug}/no-outlet`);
  if (permission && !can(role, permission)) redirect(staffHome(slug, role));
  const account = await getTenantAccount(tenant.id);
  const needed = moduleFor(permission);
  if (needed && !account.modules.includes(needed)) redirect(`/${slug}/not-in-plan`);

  // The cookie is only a preference; it can never select an outlet outside the list.
  const preferred = (await cookies()).get(outletCookie(tenant.id))?.value;
  const outlet = outlets.find((o) => o.id === preferred) ?? outlets[0];
  const actor = { tenantId: tenant.id, outletId: outlet.id, userId };
  return { tenant, role, userId, outlets, outlet, actor, account, support };
});

export type ChangeOptions = {
  /**
   * Still possible when the account is unpaid: finishing what guests already
   * ordered, and paying us.
   */
  whenUnpaid?: boolean;
};

/** Guards every action that changes something. */
export async function requireChange(slug: string, permission: Permission, opts: ChangeOptions = {}) {
  const ctx = await requirePermission(slug, permission);
  if (ctx.support) throw new AppError("You are looking in from support. Nothing can be changed");
  if (!ctx.account.canChange && !opts.whenUnpaid) {
    throw new AppError(
      ctx.role === "owner"
        ? "This account is read-only until it is paid. Open Subscription to choose a plan"
        : "This account is read-only. Please ask the owner to pay the subscription",
    );
  }
  return ctx;
}

/**
 * For staff actions. The page says which outlet it was showing, so switching
 * outlet in another tab can never send a payment or shift to the wrong one.
 */
export async function requireOutlet(slug: string, permission: Permission, outletId: string, opts?: ChangeOptions) {
  const ctx = await requireChange(slug, permission, opts);
  const outlet = ctx.outlets.find((o) => o.id === outletId);
  if (!outlet) throw new AppError("You do not have access to this outlet");
  return { ...ctx, outlet, actor: { ...ctx.actor, outletId } };
}

export const outletCookie = (tenantId: string) => `outlet_${tenantId}`;
