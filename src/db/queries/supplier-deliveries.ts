import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  goodsReceipts,
  materials,
  outlets,
  purchaseOrderLines,
  purchaseOrders,
  supplierConnections,
  supplierDeliveries,
  supplierDeliveryLines,
  supplierOrganizations,
  supplierProducts,
  tenants,
} from "@/db/schema";
import type { PurchaseOrder } from "@/db/queries/purchases";
import { companyName, lockSupplierOrder, mailRestaurant, mailSupplier } from "@/db/queries/supplier-orders";
import { nextSupplierNumber, type SupplierActor } from "@/db/queries/supplier-organizations";
import { lockRequest, type Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { canDeliver } from "@/lib/supplier";

export type SupplierDelivery = typeof supplierDeliveries.$inferSelect;
export type SupplierDeliveryLine = typeof supplierDeliveryLines.$inferSelect;

/** Quantities have three decimals; whole thousandths compare exactly. */
const thousandths = (value: string | number) => Math.round(Number(value) * 1000);
const OPEN = ["packed", "on_the_way"] as const;
const isOpen = inArray(supplierDeliveries.status, [...OPEN]);

/** The order's lines, with the supplier's name for each and what is still to be packed. */
async function linesToPack(tx: Pick<Tx, "select">, orderId: string) {
  const [lines, packed] = [
    await tx
      .select({ line: purchaseOrderLines, name: sql<string>`COALESCE(${supplierProducts.name}, ${materials.name})` })
      .from(purchaseOrderLines)
      .innerJoin(materials, eq(materials.id, purchaseOrderLines.materialId))
      .leftJoin(supplierProducts, eq(supplierProducts.id, purchaseOrderLines.productId))
      .where(eq(purchaseOrderLines.orderId, orderId))
      .orderBy(asc(purchaseOrderLines.sortOrder)),
    await tx
      .select({ orderLineId: supplierDeliveryLines.orderLineId, quantity: sql<string>`SUM(${supplierDeliveryLines.quantity})` })
      .from(supplierDeliveryLines)
      .innerJoin(supplierDeliveries, eq(supplierDeliveries.id, supplierDeliveryLines.deliveryId))
      .where(and(eq(supplierDeliveries.purchaseOrderId, orderId), isOpen))
      .groupBy(supplierDeliveryLines.orderLineId),
  ];
  return lines.map(({ line, name }) => {
    const onItsWay = packed.find((p) => p.orderLineId === line.id)?.quantity ?? 0;
    const left = thousandths(line.quantity) - thousandths(line.receivedQuantity) - thousandths(onItsWay);
    return { line, name, left: Math.max(left, 0) / 1000 };
  });
}
export const getLinesToPack = (orderId: string) => linesToPack(db, orderId);

// ============ By the supplier ============

export type DeliveryInput = {
  lines: { orderLineId: string; quantity: number; batch?: string | null; expiresOn?: string | null }[];
  driverName: string | null;
  driverPhone: string | null;
  vehicle: string | null;
  note: string | null;
  /** Leaves now, instead of waiting packed. */
  leaveNow?: boolean;
  requestKey?: string;
};

export async function createDelivery(actor: SupplierActor, orderId: string, input: DeliveryInput) {
  return db.transaction(async (tx) => {
    await lockRequest(tx, actor.organizationId, input.requestKey);
    if (input.requestKey) {
      const [existing] = await tx
        .select()
        .from(supplierDeliveries)
        .where(and(eq(supplierDeliveries.organizationId, actor.organizationId), eq(supplierDeliveries.requestKey, input.requestKey)));
      if (existing) return existing;
    }
    const order = await lockSupplierOrder(tx, actor, orderId);
    if (!canDeliver(order)) {
      throw new AppError(order.supplierStatus === "accepted" ? "This order is closed" : "The order is not agreed yet");
    }
    const lines = input.lines.filter((l) => l.quantity > 0);
    if (lines.length === 0) throw new AppError("Enter what you are delivering");
    const open = await linesToPack(tx, orderId);
    const values = lines.map((l, sortOrder) => {
      const match = open.find((o) => o.line.id === l.orderLineId);
      if (!match) throw new AppError("The order has changed. Load the page again");
      if (thousandths(l.quantity) > thousandths(match.left)) {
        throw new AppError(`Only ${match.left} ${match.line.unit} of ${match.name} are still to be delivered`);
      }
      return {
        orderLineId: match.line.id,
        name: match.name,
        unit: match.line.unit,
        price: match.line.price,
        quantity: l.quantity.toFixed(3),
        batch: l.batch || null,
        expiresOn: l.expiresOn || null,
        sortOrder,
      };
    });
    const [delivery] = await tx
      .insert(supplierDeliveries)
      .values({
        organizationId: actor.organizationId,
        connectionId: order.connectionId!,
        purchaseOrderId: orderId,
        number: await nextSupplierNumber(tx, actor.organizationId, "delivery", "DN"),
        driverName: input.driverName,
        driverPhone: input.driverPhone,
        vehicle: input.vehicle,
        note: input.note,
        createdBy: actor.userId,
        requestKey: input.requestKey,
      })
      .returning();
    await tx.insert(supplierDeliveryLines).values(values.map((v) => ({ ...v, deliveryId: delivery.id })));
    return input.leaveNow ? depart(tx, actor, order, delivery) : delivery;
  });
}

async function depart(tx: Tx, actor: SupplierActor, order: PurchaseOrder, delivery: SupplierDelivery) {
  const [sent] = await tx
    .update(supplierDeliveries)
    .set({ status: "on_the_way", sentAt: new Date() })
    .where(eq(supplierDeliveries.id, delivery.id))
    .returning();
  const name = await companyName(tx, actor);
  const driver = [delivery.driverName, delivery.driverPhone, delivery.vehicle].filter(Boolean).join(", ");
  await mailRestaurant(
    tx,
    order,
    `${name}: goods for ${order.number} are on the way`,
    `Delivery ${delivery.number} has left.${driver ? ` Driver: ${driver}.` : ""} Check the goods when they arrive and add them to stock.`,
  );
  return sent;
}

/** Order first, then its delivery, everywhere: two people can then never wait for each other. */
async function lockDelivery(tx: Tx, actor: SupplierActor, deliveryId: string) {
  const mine = and(eq(supplierDeliveries.id, deliveryId), eq(supplierDeliveries.organizationId, actor.organizationId));
  const [found] = await tx.select({ orderId: supplierDeliveries.purchaseOrderId }).from(supplierDeliveries).where(mine);
  if (!found) throw new AppError("This delivery was not found");
  const order = await lockSupplierOrder(tx, actor, found.orderId);
  const [delivery] = await tx.select().from(supplierDeliveries).where(mine).for("update");
  return { order, delivery };
}
export { lockDelivery as lockSupplierDelivery };

export async function sendDelivery(actor: SupplierActor, deliveryId: string) {
  return db.transaction(async (tx) => {
    const { order, delivery } = await lockDelivery(tx, actor, deliveryId);
    if (delivery.status !== "packed") throw new AppError("This delivery is not waiting any more");
    return depart(tx, actor, order, delivery);
  });
}

/** The goods stay with, or came back to, the supplier. */
export async function cancelDelivery(actor: SupplierActor, deliveryId: string, reason: string) {
  return db.transaction(async (tx) => {
    const { order, delivery } = await lockDelivery(tx, actor, deliveryId);
    if (delivery.status !== "packed" && delivery.status !== "on_the_way") {
      throw new AppError(delivery.status === "received" ? "The restaurant already received this delivery" : "This delivery was already cancelled");
    }
    await tx
      .update(supplierDeliveries)
      .set({ status: "cancelled", cancelReason: reason })
      .where(eq(supplierDeliveries.id, deliveryId));
    if (delivery.status === "on_the_way") {
      const name = await companyName(tx, actor);
      await mailRestaurant(tx, order, `${name}: delivery ${delivery.number} is not coming`, `The delivery for ${order.number} was cancelled: ${reason}`);
    }
  });
}

// ============ By the restaurant, while it receives goods. The order is already locked. ============

type Arrived = { materialId: string; unit: string; quantity: number; rejectedQuantity?: number };

export async function getOpenDeliveries(tx: Pick<Tx, "select">, orderId: string) {
  return tx.select().from(supplierDeliveries).where(and(eq(supplierDeliveries.purchaseOrderId, orderId), isOpen));
}

/** Checks what arrived against the delivery note and closes it. Goods not mentioned did not arrive. */
export async function closeDelivery(tx: Tx, order: PurchaseOrder, deliveryId: string, arrived: Arrived[]) {
  const [delivery] = await tx
    .select()
    .from(supplierDeliveries)
    .where(and(eq(supplierDeliveries.id, deliveryId), eq(supplierDeliveries.purchaseOrderId, order.id)))
    .for("update");
  if (!delivery) throw new AppError("This delivery was not found");
  if (delivery.status === "received") throw new AppError("This delivery was already received");
  if (delivery.status === "cancelled") throw new AppError("The supplier cancelled this delivery");
  const lines = await tx
    .select({ line: supplierDeliveryLines, materialId: purchaseOrderLines.materialId })
    .from(supplierDeliveryLines)
    .innerJoin(purchaseOrderLines, eq(purchaseOrderLines.id, supplierDeliveryLines.orderLineId))
    .where(eq(supplierDeliveryLines.deliveryId, deliveryId));
  if (arrived.some((a) => !lines.some((l) => l.materialId === a.materialId))) {
    throw new AppError("Only materials on the delivery note can be received here");
  }
  for (const { line, materialId } of lines) {
    const came = arrived.find((a) => a.materialId === materialId);
    const [accepted, rejected] = [came?.quantity ?? 0, came?.rejectedQuantity ?? 0];
    if (thousandths(accepted) + thousandths(rejected) > thousandths(line.quantity)) {
      throw new AppError(`The delivery note says ${Number(line.quantity)} ${line.unit} of ${line.name}. More cannot be received with it`);
    }
    await tx
      .update(supplierDeliveryLines)
      .set({ acceptedQuantity: accepted.toFixed(3), rejectedQuantity: rejected.toFixed(3) })
      .where(eq(supplierDeliveryLines.id, line.id));
  }
  await tx
    .update(supplierDeliveries)
    .set({ status: "received", receivedAt: new Date() })
    .where(eq(supplierDeliveries.id, deliveryId));
  const complete = lines.every(({ line, materialId }) => {
    const came = arrived.find((a) => a.materialId === materialId);
    return thousandths(came?.quantity ?? 0) === thousandths(line.quantity);
  });
  await mailSupplier(
    tx,
    delivery.connectionId,
    order,
    `received ${delivery.number}`,
    complete ? "Everything on the delivery note was accepted." : "Not everything was accepted. The order shows what was missing or rejected.",
  );
  return delivery.id;
}

/** Goods of a connected supplier that came without a delivery note still show on the supplier's side. */
export async function noteUnannounced(tx: Tx, order: PurchaseOrder, arrived: Arrived[]) {
  const [connection] = await tx.select().from(supplierConnections).where(eq(supplierConnections.id, order.connectionId!));
  const ordered = await linesToPack(tx, order.id);
  const [delivery] = await tx
    .insert(supplierDeliveries)
    .values({
      organizationId: connection.organizationId!,
      connectionId: connection.id,
      purchaseOrderId: order.id,
      number: await nextSupplierNumber(tx, connection.organizationId!, "delivery", "DN"),
      status: "received",
      byRestaurant: true,
      sentAt: new Date(),
      receivedAt: new Date(),
    })
    .returning();
  await tx.insert(supplierDeliveryLines).values(
    arrived.map((a, sortOrder) => {
      const match = ordered.find((o) => o.line.materialId === a.materialId)!;
      const rejected = a.rejectedQuantity ?? 0;
      return {
        deliveryId: delivery.id,
        orderLineId: match.line.id,
        name: match.name,
        unit: match.line.unit,
        price: match.line.price,
        quantity: ((thousandths(a.quantity) + thousandths(rejected)) / 1000).toFixed(3),
        acceptedQuantity: a.quantity.toFixed(3),
        rejectedQuantity: rejected.toFixed(3),
        sortOrder,
      };
    }),
  );
  await mailSupplier(tx, connection.id, order, `received goods for ${order.number}`, "The restaurant wrote down goods that came without a delivery note.");
  return delivery.id;
}

/** A receipt was entered wrongly, so its delivery waits to be received again. */
export async function reopenDelivery(tx: Tx, order: PurchaseOrder, deliveryId: string, reason: string) {
  const [delivery] = await tx.select().from(supplierDeliveries).where(eq(supplierDeliveries.id, deliveryId)).for("update");
  await tx
    .update(supplierDeliveries)
    .set(
      delivery.byRestaurant
        ? { status: "cancelled", cancelReason: `The restaurant took it back: ${reason}` }
        : { status: "on_the_way", receivedAt: null },
    )
    .where(eq(supplierDeliveries.id, deliveryId));
  await tx
    .update(supplierDeliveryLines)
    .set({ acceptedQuantity: null, rejectedQuantity: null })
    .where(eq(supplierDeliveryLines.deliveryId, deliveryId));
  await mailSupplier(tx, delivery.connectionId, order, `took back the receipt of ${delivery.number}`, `Reason: ${reason}`);
}

/** The restaurant ends the order. Goods already on the road have to be received or turned back first. */
export async function stopDeliveries(tx: Tx, order: PurchaseOrder, reason: string) {
  const open = await getOpenDeliveries(tx, order.id);
  if (open.some((d) => d.status === "on_the_way")) {
    throw new AppError("Goods are on the way. Receive them first, or ask the supplier to cancel the delivery");
  }
  if (open.length > 0) {
    await tx
      .update(supplierDeliveries)
      .set({ status: "cancelled", cancelReason: "The restaurant ended the order" })
      .where(inArray(supplierDeliveries.id, open.map((d) => d.id)));
  }
  await mailSupplier(tx, order.connectionId!, order, `ended order ${order.number}`, `Please deliver nothing more for this order. Reason: ${reason}`);
}

// ============ Reading ============

export async function getDeliveriesOfOrder(orderId: string) {
  const deliveries = await db
    .select()
    .from(supplierDeliveries)
    .where(eq(supplierDeliveries.purchaseOrderId, orderId))
    .orderBy(asc(supplierDeliveries.createdAt));
  const lines = deliveries.length
    ? await db
        .select({ line: supplierDeliveryLines, materialId: purchaseOrderLines.materialId })
        .from(supplierDeliveryLines)
        .innerJoin(purchaseOrderLines, eq(purchaseOrderLines.id, supplierDeliveryLines.orderLineId))
        .where(inArray(supplierDeliveryLines.deliveryId, deliveries.map((d) => d.id)))
        .orderBy(asc(supplierDeliveryLines.sortOrder))
    : [];
  return deliveries.map((delivery) => ({ delivery, lines: lines.filter((l) => l.line.deliveryId === delivery.id) }));
}

export async function getSupplierDeliveries(organizationId: string) {
  return db
    .select({ delivery: supplierDeliveries, order: { id: purchaseOrders.id, number: purchaseOrders.number }, restaurant: tenants.name, outlet: outlets.name })
    .from(supplierDeliveries)
    .innerJoin(purchaseOrders, eq(purchaseOrders.id, supplierDeliveries.purchaseOrderId))
    .innerJoin(tenants, eq(tenants.id, purchaseOrders.tenantId))
    .innerJoin(outlets, eq(outlets.id, purchaseOrders.outletId))
    .where(eq(supplierDeliveries.organizationId, organizationId))
    .orderBy(desc(supplierDeliveries.createdAt))
    .limit(100);
}

/** The delivery note, for whichever side asks. */
export async function getDelivery(side: { organizationId: string } | { outletId: string }, deliveryId: string) {
  const [row] = await db
    .select({
      delivery: supplierDeliveries,
      order: purchaseOrders,
      company: {
        name: supplierOrganizations.name,
        legalName: supplierOrganizations.legalName,
        address: supplierOrganizations.address,
        phone: supplierOrganizations.phone,
        gstin: supplierOrganizations.gstin,
      },
      restaurant: tenants.name,
      outlet: { name: outlets.name, address: outlets.address, phone: outlets.phone, gstin: outlets.gstin },
      receiptId: goodsReceipts.id,
    })
    .from(supplierDeliveries)
    .innerJoin(purchaseOrders, eq(purchaseOrders.id, supplierDeliveries.purchaseOrderId))
    .innerJoin(supplierOrganizations, eq(supplierOrganizations.id, supplierDeliveries.organizationId))
    .innerJoin(tenants, eq(tenants.id, purchaseOrders.tenantId))
    .innerJoin(outlets, eq(outlets.id, purchaseOrders.outletId))
    .leftJoin(goodsReceipts, and(eq(goodsReceipts.deliveryId, supplierDeliveries.id), sql`${goodsReceipts.reversedAt} IS NULL`))
    .where(
      and(
        eq(supplierDeliveries.id, deliveryId),
        "organizationId" in side
          ? eq(supplierDeliveries.organizationId, side.organizationId)
          : and(eq(purchaseOrders.outletId, side.outletId), inArray(supplierDeliveries.status, ["on_the_way", "received"])),
      ),
    );
  if (!row) return null;
  const lines = await db
    .select()
    .from(supplierDeliveryLines)
    .where(eq(supplierDeliveryLines.deliveryId, deliveryId))
    .orderBy(asc(supplierDeliveryLines.sortOrder));
  return { ...row, lines };
}
