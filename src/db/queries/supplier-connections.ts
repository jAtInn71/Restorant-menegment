import { and, asc, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  materials,
  materialUnits,
  supplierConnections,
  supplierOrganizations,
  supplierPrivatePrices,
  supplierProductLinks,
  supplierProducts,
  suppliers,
  tenants,
} from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { queueEmail } from "@/db/queries/emails";
import { getMaterialUnits } from "@/db/queries/materials";
import type { SupplierActor } from "@/db/queries/supplier-organizations";
import { lockRequest, type Actor, type Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { siteUrl } from "@/lib/mail";
import { from4, relatedUnits, to4, type StockUnit } from "@/lib/stock";
import { hashToken, newToken } from "@/lib/two-step";

export type SupplierConnection = typeof supplierConnections.$inferSelect;
export const LINK_DAYS = 14;

/** What a restaurant may see of a company. Never the reason it was switched off, or its other customers. */
const companyFacts = {
  id: supplierOrganizations.id,
  name: supplierOrganizations.name,
  legalName: supplierOrganizations.legalName,
  phone: supplierOrganizations.phone,
  email: supplierOrganizations.email,
  address: supplierOrganizations.address,
  gstin: supplierOrganizations.gstin,
  deliveryAreas: supplierOrganizations.deliveryAreas,
  paymentDetails: supplierOrganizations.paymentDetails,
  suspendedAt: supplierOrganizations.suspendedAt,
};

// ============ Connecting ============

/** Makes a link for one of the restaurant's suppliers and returns its secret. A new link replaces an unused one. */
export async function inviteSupplier(actor: Actor, supplierId: string, email: string | null) {
  const token = newToken();
  await db.transaction(async (tx) => {
    const [supplier] = await tx
      .select()
      .from(suppliers)
      .where(and(eq(suppliers.id, supplierId), eq(suppliers.tenantId, actor.tenantId)))
      .for("update");
    if (!supplier) throw new AppError("This supplier was not found");
    if (!supplier.isActive) throw new AppError(`${supplier.name} is not active`);
    await tx
      .delete(supplierConnections)
      .where(and(eq(supplierConnections.supplierId, supplierId), eq(supplierConnections.status, "invited")));
    const [active] = await tx
      .select({ id: supplierConnections.id })
      .from(supplierConnections)
      .where(and(eq(supplierConnections.supplierId, supplierId), eq(supplierConnections.status, "active")));
    if (active) throw new AppError(`${supplier.name} is already connected`);
    await tx.insert(supplierConnections).values({
      tenantId: actor.tenantId,
      supplierId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + LINK_DAYS * 86_400_000),
      invitedBy: actor.userId,
      paymentDays: supplier.paymentDays,
    });
    const [tenant] = await tx.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, actor.tenantId));
    if (email) {
      await queueEmail(tx, {
        to: email,
        subject: `${tenant.name} wants to send you orders online`,
        body: `${tenant.name} buys from you and wants to send its orders through this app. You can accept, change or reject each order. It is free for suppliers.\n\nOpen this link to connect. It works once, for ${LINK_DAYS} days:\n${siteUrl(`/supplier/join/${token}`)}`,
      });
    }
    await logAudit(tx, actor, "supplier.invite", `Invited supplier ${supplier.name} to connect`);
  });
  return token;
}

export async function findConnectionInvite(token: string) {
  const [row] = await db
    .select({ connection: supplierConnections, restaurant: tenants.name, supplier: suppliers })
    .from(supplierConnections)
    .innerJoin(tenants, eq(tenants.id, supplierConnections.tenantId))
    .innerJoin(suppliers, eq(suppliers.id, supplierConnections.supplierId))
    .where(
      and(
        eq(supplierConnections.tokenHash, hashToken(token)),
        eq(supplierConnections.status, "invited"),
        gt(supplierConnections.expiresAt, sql`now()`),
        isNull(tenants.suspendedAt),
        isNull(tenants.closedAt),
      ),
    );
  return row ?? null;
}

export async function acceptConnection(token: string, actor: SupplierActor) {
  const found = await findConnectionInvite(token);
  if (!found) throw new AppError("This link is no longer valid. Ask the restaurant for a new one");
  const { tenantId, supplierId } = found.connection;
  return db.transaction(async (tx) => {
    await lockRequest(tx, tenantId, "supplier connections");
    const [invite] = await tx
      .select()
      .from(supplierConnections)
      .where(and(eq(supplierConnections.id, found.connection.id), eq(supplierConnections.status, "invited")))
      .for("update");
    if (!invite) throw new AppError("This link is no longer valid. Ask the restaurant for a new one");
    const earlier = await tx
      .select()
      .from(supplierConnections)
      .where(and(eq(supplierConnections.tenantId, tenantId), eq(supplierConnections.organizationId, actor.organizationId)));
    if (earlier.some((c) => c.status === "active")) throw new AppError(`You are already connected with ${found.restaurant}`);

    const joined = { status: "active" as const, connectedAt: new Date(), endedAt: null, endedBy: null, tokenHash: null, expiresAt: null };
    // Coming back continues the old account, so an unpaid balance is not forgotten.
    const old = earlier.find((c) => c.supplierId === supplierId);
    if (old) await tx.delete(supplierConnections).where(eq(supplierConnections.id, invite.id));
    const [connection] = await tx
      .update(supplierConnections)
      .set(old ? joined : { ...joined, organizationId: actor.organizationId })
      .where(eq(supplierConnections.id, old?.id ?? invite.id))
      .returning();

    const [company] = await tx.select().from(supplierOrganizations).where(eq(supplierOrganizations.id, actor.organizationId));
    await tx
      .update(suppliers)
      .set({
        phone: found.supplier.phone ?? company.phone,
        email: found.supplier.email ?? company.email,
        address: found.supplier.address ?? company.address,
        gstin: found.supplier.gstin ?? company.gstin,
        updatedAt: new Date(),
      })
      .where(eq(suppliers.id, supplierId));
    await logAudit(tx, { tenantId, userId: null }, "supplier.connect", `${company.name} connected as supplier ${found.supplier.name}`);
    return connection;
  });
}

async function finish(tx: Tx, connection: SupplierConnection, side: "restaurant" | "supplier", userId: string | null) {
  if (connection.status === "ended") throw new AppError("This connection has already ended");
  if (connection.status === "invited") {
    await tx.delete(supplierConnections).where(eq(supplierConnections.id, connection.id));
  } else {
    await tx
      .update(supplierConnections)
      .set({ status: "ended", endedAt: new Date(), endedBy: side })
      .where(eq(supplierConnections.id, connection.id));
  }
  const [supplier] = await tx.select({ name: suppliers.name }).from(suppliers).where(eq(suppliers.id, connection.supplierId));
  await logAudit(
    tx,
    { tenantId: connection.tenantId, userId },
    "supplier.disconnect",
    connection.status === "invited"
      ? `Took back the invitation of supplier ${supplier.name}`
      : `The connection with ${supplier.name} was ended by the ${side}`,
  );
}

/** Stops new orders, or takes back an unused invitation. */
export async function endConnectionByRestaurant(actor: Actor, connectionId: string) {
  await db.transaction(async (tx) => {
    const [connection] = await tx
      .select()
      .from(supplierConnections)
      .where(and(eq(supplierConnections.id, connectionId), eq(supplierConnections.tenantId, actor.tenantId)))
      .for("update");
    if (!connection) throw new AppError("This connection was not found");
    await finish(tx, connection, "restaurant", actor.userId);
  });
}

/** Locks one of the supplier's own connections. */
export async function lockConnection(tx: Tx, actor: SupplierActor, connectionId: string) {
  const [connection] = await tx
    .select()
    .from(supplierConnections)
    .where(and(eq(supplierConnections.id, connectionId), eq(supplierConnections.organizationId, actor.organizationId)))
    .for("update");
  if (!connection) throw new AppError("This restaurant was not found");
  return connection;
}

export async function endConnectionBySupplier(actor: SupplierActor, connectionId: string) {
  await db.transaction(async (tx) => finish(tx, await lockConnection(tx, actor, connectionId), "supplier", null));
}

/** The latest connection of a restaurant's supplier entry, also an ended one, because its money may still be open. */
export async function getConnection(tenantId: string, supplierId: string) {
  const rows = await db
    .select({ connection: supplierConnections, company: companyFacts })
    .from(supplierConnections)
    .leftJoin(supplierOrganizations, eq(supplierOrganizations.id, supplierConnections.organizationId))
    .where(and(eq(supplierConnections.supplierId, supplierId), eq(supplierConnections.tenantId, tenantId)))
    .orderBy(desc(supplierConnections.createdAt));
  const current = rows.find((r) => r.connection.status !== "ended") ?? null;
  return { current, ended: rows.filter((r) => r.connection.status === "ended") };
}

/** The connection a new order goes through. None while the supplier is switched off by the platform. */
export async function findOpenConnection(tx: Pick<Tx, "select">, tenantId: string, supplierId: string) {
  const [row] = await tx
    .select({ connection: supplierConnections, company: companyFacts })
    .from(supplierConnections)
    .innerJoin(supplierOrganizations, eq(supplierOrganizations.id, supplierConnections.organizationId))
    .where(
      and(
        eq(supplierConnections.tenantId, tenantId),
        eq(supplierConnections.supplierId, supplierId),
        eq(supplierConnections.status, "active"),
        isNull(supplierOrganizations.suspendedAt),
      ),
    );
  return row ?? null;
}

// ============ Terms and private prices, set by the supplier ============

export async function saveTerms(actor: SupplierActor, connectionId: string, terms: { creditLimit: number | null; paymentDays: number }) {
  await db.transaction(async (tx) => {
    await lockConnection(tx, actor, connectionId);
    await tx
      .update(supplierConnections)
      .set({ creditLimit: terms.creditLimit?.toFixed(2) ?? null, paymentDays: terms.paymentDays })
      .where(eq(supplierConnections.id, connectionId));
  });
}

/** Replaces all private prices of one restaurant. Products left out go by the normal price. */
export async function savePrivatePrices(actor: SupplierActor, connectionId: string, prices: { productId: string; price: number }[]) {
  await db.transaction(async (tx) => {
    await lockConnection(tx, actor, connectionId);
    if (prices.length > 0) {
      const own = await tx
        .select({ id: supplierProducts.id })
        .from(supplierProducts)
        .where(
          and(
            eq(supplierProducts.organizationId, actor.organizationId),
            inArray(supplierProducts.id, prices.map((p) => p.productId)),
          ),
        );
      if (own.length !== prices.length) throw new AppError("A product was not found. Load the page again");
    }
    await tx.delete(supplierPrivatePrices).where(eq(supplierPrivatePrices.connectionId, connectionId));
    if (prices.length > 0) {
      await tx
        .insert(supplierPrivatePrices)
        .values(prices.map((p) => ({ connectionId, productId: p.productId, price: p.price.toFixed(2) })));
    }
  });
}

// ============ The supplier's products as the restaurant's materials ============

/** What one restaurant can buy, at its own price, and which material each product is. */
export async function getConnectionProducts(connectionId: string) {
  return db
    .select({
      product: supplierProducts,
      listPrice: supplierProducts.price,
      privatePrice: supplierPrivatePrices.price,
      materialId: supplierProductLinks.materialId,
      material: materials.name,
    })
    .from(supplierConnections)
    .innerJoin(supplierProducts, eq(supplierProducts.organizationId, supplierConnections.organizationId))
    .leftJoin(
      supplierPrivatePrices,
      and(eq(supplierPrivatePrices.connectionId, supplierConnections.id), eq(supplierPrivatePrices.productId, supplierProducts.id)),
    )
    .leftJoin(
      supplierProductLinks,
      and(eq(supplierProductLinks.connectionId, supplierConnections.id), eq(supplierProductLinks.productId, supplierProducts.id)),
    )
    .leftJoin(materials, eq(materials.id, supplierProductLinks.materialId))
    .where(and(eq(supplierConnections.id, connectionId), eq(supplierProducts.isActive, true)))
    .orderBy(asc(supplierProducts.name), asc(supplierProducts.size));
}

/** Finds the unit of the restaurant that equals the supplier's pack, and adds it when it is missing. */
async function unitForPack(
  tx: Tx,
  material: { id: string; name: string; unit: StockUnit },
  product: Pick<typeof supplierProducts.$inferSelect, "name" | "pack" | "size" | "unit">,
) {
  const related = relatedUnits(material.unit).find((u) => u.name === product.unit);
  if (!related) throw new AppError(`${product.name} is sold in ${product.unit}, but ${material.name} is counted in ${material.unit}`);
  const size = to4(Number(product.size) * related.size);
  if (size === 0) throw new AppError(`One ${product.pack} of ${product.name} is too little to count in ${material.unit}`);
  const [known] = await getMaterialUnits(tx, await tenantOf(tx, material.id), [material.id]);
  const names = [product.pack, `${product.pack} ${Number(product.size)} ${product.unit}`];
  for (const name of names) {
    const same = known.units.find((u) => u.name.toLowerCase() === name.toLowerCase());
    if (same && to4(same.size) !== size) continue;
    if (!same) await tx.insert(materialUnits).values({ materialId: material.id, name, size: from4(size) });
    return { unit: same?.name ?? name, unitSize: from4(size) };
  }
  throw new AppError(`${material.name} already has another pack called ${names[1]}`);
}
async function tenantOf(tx: Tx, materialId: string) {
  const [row] = await tx.select({ tenantId: materials.tenantId }).from(materials).where(eq(materials.id, materialId));
  return row.tenantId;
}

/**
 * Replaces the whole list. "new" adds the product as a material of the
 * restaurant. A material can come from one product of a supplier only,
 * otherwise its price would not be clear.
 */
export async function saveProductLinks(
  actor: Actor,
  supplierId: string,
  choices: { productId: string; materialId: string | "new" }[],
) {
  await db.transaction(async (tx) => {
    await lockRequest(tx, actor.tenantId, "supplier products");
    const found = await findOpenConnection(tx, actor.tenantId, supplierId);
    if (!found) throw new AppError("This supplier is not connected");
    const { connection, company } = found;
    const chosen = choices.map((c) => c.materialId).filter((m) => m !== "new");
    if (new Set(chosen).size !== chosen.length) throw new AppError("One of your materials is chosen for two products");
    const products = await tx.select().from(supplierProducts).where(eq(supplierProducts.organizationId, company.id));
    const own = chosen.length
      ? await tx.select().from(materials).where(and(eq(materials.tenantId, actor.tenantId), inArray(materials.id, chosen)))
      : [];
    // Links to products the supplier switched off are not on the form, so they stay.
    const offered = products.filter((p) => p.isActive).map((p) => p.id);
    if (offered.length > 0) {
      await tx
        .delete(supplierProductLinks)
        .where(and(eq(supplierProductLinks.connectionId, connection.id), inArray(supplierProductLinks.productId, offered)));
    }
    for (const choice of choices) {
      const product = products.find((p) => p.id === choice.productId && p.isActive);
      if (!product) throw new AppError("A product was not found. Load the page again");
      let material = own.find((m) => m.id === choice.materialId);
      if (choice.materialId === "new") {
        [material] = await tx
          .insert(materials)
          .values({ tenantId: actor.tenantId, name: product.name.slice(0, 80), category: product.category, unit: product.unit })
          .onConflictDoNothing()
          .returning();
        if (!material) throw new AppError(`You already have a material called ${product.name}. Choose it in the list`);
      }
      if (!material) throw new AppError("A material was not found. Load the page again");
      const pack = await unitForPack(tx, material, product);
      const added = await tx
        .insert(supplierProductLinks)
        .values({ connectionId: connection.id, productId: product.id, materialId: material.id, ...pack })
        .onConflictDoNothing()
        .returning();
      if (added.length === 0) throw new AppError(`${material.name} is already linked to another product of this supplier`);
    }
    await logAudit(tx, actor, "supplier.products", `Linked ${choices.length} products of ${company.name} to materials`);
  });
}

/** Agreed prices of connected suppliers, in the same shape as prices the restaurant keeps itself. */
export async function getLinkedPrices(tenantId: string) {
  return db
    .select({
      supplierId: supplierConnections.supplierId,
      materialId: supplierProductLinks.materialId,
      unit: supplierProductLinks.unit,
      unitSize: supplierProductLinks.unitSize,
      price: sql<string>`COALESCE(${supplierPrivatePrices.price}, ${supplierProducts.price})`,
    })
    .from(supplierProductLinks)
    .innerJoin(supplierConnections, eq(supplierConnections.id, supplierProductLinks.connectionId))
    .innerJoin(supplierOrganizations, eq(supplierOrganizations.id, supplierConnections.organizationId))
    .innerJoin(supplierProducts, eq(supplierProducts.id, supplierProductLinks.productId))
    .leftJoin(
      supplierPrivatePrices,
      and(
        eq(supplierPrivatePrices.connectionId, supplierProductLinks.connectionId),
        eq(supplierPrivatePrices.productId, supplierProductLinks.productId),
      ),
    )
    .where(
      and(
        eq(supplierConnections.tenantId, tenantId),
        eq(supplierConnections.status, "active"),
        isNull(supplierOrganizations.suspendedAt),
        eq(supplierProducts.isActive, true),
      ),
    );
}

/** Ids of the restaurant's suppliers that are connected now. */
export async function getConnectedSuppliers(tenantId: string) {
  const rows = await db
    .select({ supplierId: supplierConnections.supplierId })
    .from(supplierConnections)
    .where(and(eq(supplierConnections.tenantId, tenantId), eq(supplierConnections.status, "active")));
  return new Set(rows.map((r) => r.supplierId));
}
