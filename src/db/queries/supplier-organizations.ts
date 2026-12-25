import { and, asc, desc, eq, ilike, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  supplierConnections,
  supplierCounters,
  supplierInvitations,
  supplierOrganizations,
  supplierPrivatePrices,
  supplierProductLinks,
  supplierProducts,
  supplierUsers,
  users,
} from "@/db/schema";
import { queueEmail } from "@/db/queries/emails";
import { logPlatform } from "@/db/queries/platform";
import { businessDate, financialYear, type Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { siteUrl } from "@/lib/mail";
import { from4, STOCK_UNITS, to4 } from "@/lib/stock";
import { SUPPLIER_TIME_ZONE, type SupplierRole } from "@/lib/supplier";
import { hashToken, newToken } from "@/lib/two-step";

export type SupplierOrganization = typeof supplierOrganizations.$inferSelect;
export type SupplierProduct = typeof supplierProducts.$inferSelect;
/** Someone working for a supplier. Every change is limited to their company. */
export type SupplierActor = { organizationId: string; userId: string };

const INVITE_DAYS = 7;

// ============ Company and team ============

export type OrganizationInput = Pick<
  SupplierOrganization,
  "name" | "legalName" | "phone" | "email" | "address" | "gstin" | "stateCode" | "deliveryAreas" | "paymentDetails" | "invoicePrefix"
>;

export async function createOrganization(userId: string, input: Partial<OrganizationInput> & Pick<OrganizationInput, "name" | "email">) {
  return db.transaction(async (tx) => {
    const [organization] = await tx.insert(supplierOrganizations).values(input).returning();
    await tx.insert(supplierUsers).values({ organizationId: organization.id, userId, role: "owner" });
    return organization;
  });
}

export async function saveOrganization(actor: SupplierActor, input: OrganizationInput) {
  await db
    .update(supplierOrganizations)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(supplierOrganizations.id, actor.organizationId));
}

export async function getOrganizationsForUser(userId: string) {
  return db
    .select({ organization: supplierOrganizations, role: supplierUsers.role })
    .from(supplierUsers)
    .innerJoin(supplierOrganizations, eq(supplierOrganizations.id, supplierUsers.organizationId))
    .where(eq(supplierUsers.userId, userId))
    .orderBy(asc(supplierOrganizations.name));
}

export async function getMembership(organizationId: string, userId: string) {
  const [row] = await db
    .select({ organization: supplierOrganizations, role: supplierUsers.role })
    .from(supplierUsers)
    .innerJoin(supplierOrganizations, eq(supplierOrganizations.id, supplierUsers.organizationId))
    .where(and(eq(supplierUsers.organizationId, organizationId), eq(supplierUsers.userId, userId)));
  return row ?? null;
}

export async function getSupplierTeam(organizationId: string) {
  const [members, invited] = await Promise.all([
    db
      .select({ id: users.id, name: users.name, email: users.email, role: supplierUsers.role })
      .from(supplierUsers)
      .innerJoin(users, eq(users.id, supplierUsers.userId))
      .where(eq(supplierUsers.organizationId, organizationId))
      .orderBy(asc(supplierUsers.createdAt)),
    db
      .select()
      .from(supplierInvitations)
      .where(and(eq(supplierInvitations.organizationId, organizationId), isNull(supplierInvitations.acceptedAt)))
      .orderBy(asc(supplierInvitations.createdAt)),
  ]);
  return { members, invited };
}

/** Returns the secret for the link. It cannot be read again later. */
export async function inviteColleague(actor: SupplierActor, input: { email: string; role: SupplierRole }) {
  const token = newToken();
  await db.transaction(async (tx) => {
    const [member] = await tx
      .select({ id: users.id })
      .from(supplierUsers)
      .innerJoin(users, eq(users.id, supplierUsers.userId))
      .where(and(eq(supplierUsers.organizationId, actor.organizationId), eq(users.email, input.email)));
    if (member) throw new AppError("This person is already on your team");
    // Inviting again replaces the old link.
    await tx
      .delete(supplierInvitations)
      .where(
        and(
          eq(supplierInvitations.organizationId, actor.organizationId),
          eq(supplierInvitations.email, input.email),
          isNull(supplierInvitations.acceptedAt),
        ),
      );
    await tx.insert(supplierInvitations).values({
      ...input,
      organizationId: actor.organizationId,
      invitedBy: actor.userId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
    });
    const [organization] = await tx.select().from(supplierOrganizations).where(eq(supplierOrganizations.id, actor.organizationId));
    await queueEmail(tx, {
      to: input.email,
      subject: `You are invited to work at ${organization.name}`,
      body: `${organization.name} invites you to handle restaurant orders.\n\nOpen this link to join. It works once, for ${INVITE_DAYS} days:\n${siteUrl(`/supplier/invite/${token}`)}`,
    });
  });
  return token;
}

export async function cancelColleagueInvite(actor: SupplierActor, invitationId: string) {
  await db
    .delete(supplierInvitations)
    .where(
      and(
        eq(supplierInvitations.id, invitationId),
        eq(supplierInvitations.organizationId, actor.organizationId),
        isNull(supplierInvitations.acceptedAt),
      ),
    );
}

export async function findColleagueInvite(token: string) {
  const [row] = await db
    .select({ invitation: supplierInvitations, organization: supplierOrganizations })
    .from(supplierInvitations)
    .innerJoin(supplierOrganizations, eq(supplierOrganizations.id, supplierInvitations.organizationId))
    .where(
      and(
        eq(supplierInvitations.tokenHash, hashToken(token)),
        isNull(supplierInvitations.acceptedAt),
        isNull(supplierOrganizations.suspendedAt),
      ),
    );
  return row && row.invitation.expiresAt > new Date() ? row : null;
}

export async function acceptColleagueInvite(token: string, userId: string) {
  return db.transaction(async (tx) => {
    const [invitation] = await tx
      .select()
      .from(supplierInvitations)
      .where(and(eq(supplierInvitations.tokenHash, hashToken(token)), isNull(supplierInvitations.acceptedAt)))
      .for("update");
    if (!invitation || invitation.expiresAt <= new Date()) throw new AppError("This invitation is no longer valid");
    const [user] = await tx.select().from(users).where(eq(users.id, userId));
    if (user?.email !== invitation.email) throw new AppError("This invitation is for a different email address");
    await tx
      .insert(supplierUsers)
      .values({ organizationId: invitation.organizationId, userId, role: invitation.role })
      .onConflictDoNothing();
    await tx.update(supplierInvitations).set({ acceptedAt: new Date() }).where(eq(supplierInvitations.id, invitation.id));
    return invitation;
  });
}

/** Nobody can remove themselves, so a company always keeps the owner who does this. */
export async function removeColleague(actor: SupplierActor, userId: string) {
  if (userId === actor.userId) throw new AppError("You cannot remove yourself");
  await db
    .delete(supplierUsers)
    .where(and(eq(supplierUsers.organizationId, actor.organizationId), eq(supplierUsers.userId, userId)));
}

/** Runs inside the caller's transaction, so a failed paper gives its number back and leaves no gap. */
export async function nextSupplierNumber(
  tx: Tx,
  organizationId: string,
  kind: (typeof supplierCounters.$inferInsert)["kind"],
  prefix: string,
) {
  const period = financialYear(businessDate(SUPPLIER_TIME_ZONE));
  const [row] = await tx
    .insert(supplierCounters)
    .values({ organizationId, kind, period, lastNumber: 1 })
    .onConflictDoUpdate({
      target: [supplierCounters.organizationId, supplierCounters.kind, supplierCounters.period],
      set: { lastNumber: sql`${supplierCounters.lastNumber} + 1` },
    })
    .returning({ number: supplierCounters.lastNumber });
  return `${prefix}/${period}/${String(row.number).padStart(4, "0")}`;
}

// ============ Products ============

export type ProductInput = {
  name: string;
  code: string | null;
  category: string | null;
  pack: string;
  size: number;
  unit: SupplierProduct["unit"];
  price: number;
  gstRate: string;
  hsnCode: string | null;
  isActive: boolean;
};

export async function getProducts(organizationId: string) {
  return db
    .select()
    .from(supplierProducts)
    .where(eq(supplierProducts.organizationId, organizationId))
    .orderBy(desc(supplierProducts.isActive), asc(supplierProducts.name), asc(supplierProducts.size));
}

/** A restaurant counts its stock from the pack, so a pack in use never changes. */
async function packInUse(tx: Pick<Tx, "execute">, productId: string) {
  const { rows } = await tx.execute(sql`
    SELECT EXISTS (SELECT 1 FROM ${supplierProductLinks} WHERE product_id = ${productId})
      OR EXISTS (SELECT 1 FROM ${supplierPrivatePrices} WHERE product_id = ${productId})
      OR EXISTS (SELECT 1 FROM purchase_order_lines WHERE product_id = ${productId}) AS used`);
  return Boolean(rows[0].used);
}

export async function getProduct(organizationId: string, productId: string) {
  const [product] = await db
    .select()
    .from(supplierProducts)
    .where(and(eq(supplierProducts.id, productId), eq(supplierProducts.organizationId, organizationId)));
  return product ? { product, packFixed: await packInUse(db, productId) } : null;
}

export async function saveProduct(actor: SupplierActor, productId: string | null, input: ProductInput) {
  const builtIn = STOCK_UNITS.find((u) => u === input.pack.toLowerCase());
  if (builtIn && (builtIn !== input.unit || input.size !== 1)) {
    throw new AppError(`"${input.pack}" is a unit, not a pack. Use 1 ${builtIn}, or a pack name such as Bag or Box`);
  }
  return db.transaction(async (tx) => {
    const mine = eq(supplierProducts.organizationId, actor.organizationId);
    if (input.code) {
      const [clash] = await tx
        .select({ name: supplierProducts.name })
        .from(supplierProducts)
        .where(
          and(mine, productId ? ne(supplierProducts.id, productId) : undefined, sql`lower(${supplierProducts.code}) = lower(${input.code})`),
        );
      if (clash) throw new AppError(`The code ${input.code} is used by ${clash.name}`);
    }
    const values = { ...input, pack: builtIn ?? input.pack, size: from4(to4(input.size)), price: input.price.toFixed(2) };
    if (!productId) {
      const [saved] = await tx.insert(supplierProducts).values({ ...values, organizationId: actor.organizationId }).returning();
      return saved;
    }
    const [current] = await tx
      .select()
      .from(supplierProducts)
      .where(and(mine, eq(supplierProducts.id, productId)))
      .for("update");
    if (!current) throw new AppError("This product was not found");
    const samePack = current.pack === values.pack && current.size === values.size && current.unit === values.unit;
    if (!samePack && (await packInUse(tx, productId))) {
      throw new AppError("Restaurants already use this pack. Add a new product for another pack");
    }
    const [saved] = await tx
      .update(supplierProducts)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(supplierProducts.id, productId))
      .returning();
    return saved;
  });
}

// ============ For the platform's own team ============

export async function searchOrganizations(q?: string) {
  const like = q ? `%${q.replace(/[\\%_]/g, "\\$&")}%` : null;
  return db
    .select({
      organization: supplierOrganizations,
      customers: sql<number>`(SELECT COUNT(*)::int FROM ${supplierConnections} c WHERE c.organization_id = "supplier_organizations"."id" AND c.status = 'active')`,
      orders: sql<number>`(SELECT COUNT(*)::int FROM purchase_orders o JOIN ${supplierConnections} c ON c.id = o.connection_id WHERE c.organization_id = "supplier_organizations"."id")`,
    })
    .from(supplierOrganizations)
    .where(
      like
        ? or(
            ilike(supplierOrganizations.name, like),
            ilike(supplierOrganizations.email, like),
            ilike(supplierOrganizations.phone, like),
            ilike(supplierOrganizations.gstin, like),
          )
        : undefined,
    )
    .orderBy(desc(supplierOrganizations.createdAt))
    .limit(100);
}

/** Switches a supplier off with a reason, or on again with null. */
export async function setOrganizationSuspended(adminId: string, organizationId: string, reason: string | null) {
  await db.transaction(async (tx) => {
    const [organization] = await tx
      .update(supplierOrganizations)
      .set({ suspendedAt: reason ? new Date() : null, suspendReason: reason, updatedAt: new Date() })
      .where(eq(supplierOrganizations.id, organizationId))
      .returning();
    if (!organization) throw new AppError("This supplier was not found");
    await logPlatform(tx, {
      userId: adminId,
      action: reason ? "supplier.suspend" : "supplier.resume",
      summary: reason ? `Switched off supplier ${organization.name}: ${reason}` : `Switched on supplier ${organization.name}`,
    });
  });
}
