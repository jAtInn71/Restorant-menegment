import { describe, expect, it } from "vitest";
import { and, eq, like } from "drizzle-orm";
import { db } from "@/db";
import { emails, purchaseOrders, supplierConnections, supplierOrganizations, supplierUsers } from "@/db/schema";
import { getMaterial, saveMaterial } from "@/db/queries/materials";
import {
  approvePurchaseOrder, endPurchaseOrder, getPurchaseOrder, getSupplierPrices, markPurchaseOrderSent, receiveGoods, savePurchaseOrder,
  saveSupplier, undoReceipt,
} from "@/db/queries/purchases";
import { findBalanceErrors, getStock } from "@/db/queries/stock";
import {
  acceptConnection, endConnectionByRestaurant, endConnectionBySupplier, findConnectionInvite, getConnection, getConnectionProducts,
  inviteSupplier, savePrivatePrices, saveProductLinks, saveTerms,
} from "@/db/queries/supplier-connections";
import { cancelDelivery, createDelivery, getDeliveriesOfOrder, getDelivery, sendDelivery } from "@/db/queries/supplier-deliveries";
import {
  createBill, decidePayment, getBalances, getBill, getCustomer, getOpenAmounts, getStatement, recordPayment, reportPayment, reversePayment,
} from "@/db/queries/supplier-money";
import { agreeToOffer, answerOrder, getSupplierOrder, getSupplierOrders, rejectOrder } from "@/db/queries/supplier-orders";
import {
  acceptColleagueInvite, createOrganization, inviteColleague, removeColleague, saveProduct, setOrganizationSuspended,
  type ProductInput, type SupplierActor,
} from "@/db/queries/supplier-organizations";
import { businessDate } from "@/db/tx";
import { addDays } from "@/lib/day";
import { networkStatus, splitGst } from "@/lib/supplier";
import { organizationSchema, privatePricesSchema, receiptSchema, rowsFrom, supplierDeliverySchema } from "@/lib/validation";
import { makeRestaurant, makeUser } from "./helpers";

const TZ = "Asia/Kolkata";
const TODAY = businessDate(TZ);
type Restaurant = Awaited<ReturnType<typeof makeRestaurant>>;

const RICE: ProductInput = {
  name: "Basmati rice", code: null, category: "Grains", pack: "Bag", size: 25, unit: "kg", price: 2100, gstRate: "0.0500",
  hsnCode: "1006", isActive: true,
};
async function company(name = "Fresh Foods") {
  const user = await makeUser();
  const organization = await createOrganization(user.id, { name, email: user.email });
  const actor: SupplierActor = { organizationId: organization.id, userId: user.id };
  return { organization, user, actor };
}
const newSupplier = (r: Restaurant, name = "Fresh Foods") =>
  saveSupplier(
    r.actor, null,
    { name, contactName: null, phone: null, email: null, address: null, gstin: null, paymentDays: 7, isActive: true }, [],
  );
const newMaterial = (r: Restaurant, name: string, unit: "kg" | "g" | "l" = "kg") =>
  saveMaterial(r.actor, null, { name, code: null, category: null, unit, storagePlace: null, isActive: true }, []);

/** A restaurant and a supplier who already work together; rice is linked, sugar is not. */
async function network() {
  const r = await makeRestaurant();
  const s = await company();
  const supplier = await newSupplier(r);
  const connection = await acceptConnection(await inviteSupplier(r.actor, supplier.id, null), s.actor);
  const product = await saveProduct(s.actor, null, RICE);
  const [rice, sugar] = [await newMaterial(r, "Rice"), await newMaterial(r, "Sugar")];
  await saveProductLinks(r.actor, supplier.id, [{ productId: product.id, materialId: rice.id }]);
  return { r, s, supplier, connection, product, rice, sugar };
}
type Network = Awaited<ReturnType<typeof network>>;

/** 10 bags of rice at ₹2,000 and 20 kg of sugar at ₹45, sent to the supplier: ₹20,900. */
async function sentOrder(n: Network) {
  const order = await savePurchaseOrder(TZ, n.r.actor, null, {
    supplierId: n.supplier.id,
    lines: [
      { materialId: n.rice.id, unit: "Bag", quantity: 10, price: 2000 },
      { materialId: n.sugar.id, unit: "kg", quantity: 20, price: 45 },
    ],
  });
  await approvePurchaseOrder(n.r.actor, order.id);
  await markPurchaseOrderSent(n.r.actor, order.id);
  return order.id;
}
const seen = async (n: Network, orderId: string) => (await getSupplierOrder(n.s.organization.id, orderId))!;
const lineIds = async (n: Network, orderId: string) => {
  const { lines } = await seen(n, orderId);
  return { rice: lines[0].line.id, sugar: lines[1].line.id };
};
const answer = async (n: Network, orderId: string, rice: [number, number] = [10, 2000], sugar: [number, number] = [20, 45], overLimit = false) => {
  const ids = await lineIds(n, orderId);
  return answerOrder(n.s.actor, orderId, {
    lines: [{ id: ids.rice, quantity: rice[0], price: rice[1] }, { id: ids.sugar, quantity: sugar[0], price: sugar[1] }],
    promisedOn: null, note: null, overLimit,
  });
};
const deliver = async (n: Network, orderId: string, rice: number, sugar: number, leaveNow = true) => {
  const ids = await lineIds(n, orderId);
  return createDelivery(n.s.actor, orderId, {
    lines: [{ orderLineId: ids.rice, quantity: rice, batch: "B7", expiresOn: "2027-06-30" }, { orderLineId: ids.sugar, quantity: sugar }],
    driverName: "Ravi", driverPhone: null, vehicle: null, note: null, leaveNow,
  });
};
const receive = (n: Network, orderId: string, deliveryId: string | undefined, rice: [number, number], sugar: [number, number]) =>
  receiveGoods(TZ, n.r.actor, {
    purchaseOrderId: orderId, deliveryId,
    lines: [
      { materialId: n.rice.id, unit: "Bag", quantity: rice[0], rejectedQuantity: rice[1] },
      { materialId: n.sugar.id, unit: "kg", quantity: sugar[0], rejectedQuantity: sugar[1] },
    ],
  });
const inStock = async (n: Network, materialId: string) => (await getStock(n.r.tenant.id, n.r.outlet.id, { materialId }))[0].quantity;
const status = async (orderId: string) => (await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, orderId)))[0];
const balance = async (n: Network) => (await getBalances(db, [n.connection.id]))[0];
const mailsTo = async (to: string, subject: string) =>
  (await db.select().from(emails).where(and(eq(emails.to, to), like(emails.subject, `%${subject}%`)))).length;

describe("the whole way", () => {
  it("sends an order, accepts it with a change, delivers it and updates the restaurant's stock", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    expect(await mailsTo(n.s.user.email, "new order")).toBe(1);
    expect((await seen(n, orderId)).lines.map((l) => [l.name, l.ownPrice])).toEqual([["Basmati rice", "2100.00"], ["Sugar", null]]);

    // 8 bags instead of 10, at a higher price.
    const offer = await answer(n, orderId, [8, 2050]);
    expect(offer).toMatchObject({ supplierStatus: "changed", total: "20900.00" });
    await expect(deliver(n, orderId, 8, 20)).rejects.toThrow("not agreed yet");
    await agreeToOffer(n.r.actor, orderId, offer.answeredAt!.toISOString());
    expect(await status(orderId)).toMatchObject({ supplierStatus: "accepted", total: "17300.00" });

    const delivery = await deliver(n, orderId, 8, 20);
    expect(delivery).toMatchObject({ status: "on_the_way", number: expect.stringMatching(/^DN\/\d\d-\d\d\/0001$/) });
    expect(await inStock(n, n.rice.id)).toBe(0);

    // One bag is torn, and 5 kg of sugar never came.
    const receipt = await receive(n, orderId, delivery.id, [7, 1], [15, 0]);
    expect(receipt.total).toBe("15025.00");
    expect(await inStock(n, n.rice.id)).toBe(175);
    expect(await inStock(n, n.sugar.id)).toBe(15);
    expect(await findBalanceErrors(n.r.outlet.id)).toEqual([]);

    // The supplier sees what was accepted, and what is still to come.
    const after = await seen(n, orderId);
    expect(after.order.status).toBe("partly_received");
    expect(after.lines.map((l) => l.line.receivedQuantity)).toEqual(["7.000", "15.000"]);
    const [{ delivery: done, lines }] = await getDeliveriesOfOrder(orderId);
    expect(done.status).toBe("received");
    expect(lines.map((l) => [l.line.acceptedQuantity, l.line.rejectedQuantity])).toEqual([["7.000", "1.000"], ["15.000", "0.000"]]);

    const second = await deliver(n, orderId, 1, 5);
    await receive(n, orderId, second.id, [1, 0], [5, 0]);
    expect((await status(orderId)).status).toBe("received");
    expect(await inStock(n, n.rice.id)).toBe(200);
  });
});

describe("connecting", () => {
  it("works once per link, for one supplier entry and one company", async () => {
    const r = await makeRestaurant();
    const [a, b] = [await company("A"), await company("B")];
    const supplier = await newSupplier(r);
    const old = await inviteSupplier(r.actor, supplier.id, null);
    const token = await inviteSupplier(r.actor, supplier.id, "shop@example.test");
    expect(await mailsTo("shop@example.test", "wants to send you orders")).toBe(1);
    expect(await findConnectionInvite(old)).toBeNull();
    await acceptConnection(token, a.actor);
    await expect(acceptConnection(token, b.actor)).rejects.toThrow("no longer valid");
    await expect(inviteSupplier(r.actor, supplier.id, null)).rejects.toThrow("already connected");
    const other = await newSupplier(r, "Other name");
    await expect(acceptConnection(await inviteSupplier(r.actor, other.id, null), a.actor)).rejects.toThrow("already connected with");
  });

  it("refuses old links and other restaurants' suppliers", async () => {
    const [r, stranger] = [await makeRestaurant(), await makeRestaurant()];
    const supplier = await newSupplier(r);
    await expect(inviteSupplier(stranger.actor, supplier.id, null)).rejects.toThrow("not found");
    const token = await inviteSupplier(r.actor, supplier.id, null);
    await db.update(supplierConnections).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(supplierConnections.supplierId, supplier.id));
    await expect(acceptConnection(token, (await company()).actor)).rejects.toThrow("no longer valid");
  });

  it("lets two people press Connect at once without connecting twice", async () => {
    const r = await makeRestaurant();
    const [a, b] = [await company("A"), await company("B")];
    const token = await inviteSupplier(r.actor, (await newSupplier(r)).id, null);
    const done = await Promise.allSettled([acceptConnection(token, a.actor), acceptConnection(token, b.actor)]);
    expect(done.filter((d) => d.status === "fulfilled")).toHaveLength(1);
  });

  it("ends for new orders only, and coming back continues the old account", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    await answer(n, orderId);
    await recordPayment(n.s.actor, n.connection.id, { amount: 500, method: "cash", reference: null, paidOn: TODAY });
    await endConnectionBySupplier(n.s.actor, n.connection.id);
    // The open order can still be finished.
    await receive(n, orderId, (await deliver(n, orderId, 10, 20)).id, [10, 0], [20, 0]);
    const next = await sentOrder(n);
    expect(await status(next)).toMatchObject({ status: "sent", connectionId: null, supplierStatus: null });
    const back = await acceptConnection(await inviteSupplier(n.r.actor, n.supplier.id, null), n.s.actor);
    expect(back.id).toBe(n.connection.id);
    expect((await balance(n)).due).toBe(-50_000);
    expect((await getConnection(n.r.tenant.id, n.supplier.id)).ended).toHaveLength(0);
  });
});

describe("products and prices", () => {
  it("fills in the private price before the normal one, and only for its own restaurant", async () => {
    const n = await network();
    const price = async (x: Network) => (await getSupplierPrices(x.r.tenant.id)).find((p) => p.materialId === x.rice.id);
    expect(await price(n)).toMatchObject({ unit: "Bag", unitSize: "25.0000", price: "2100.00" });
    await savePrivatePrices(n.s.actor, n.connection.id, [{ productId: n.product.id, price: 1999.5 }]);
    expect((await price(n))?.price).toBe("1999.50");
    const other = await makeRestaurant();
    const second = await acceptConnection(await inviteSupplier(other.actor, (await newSupplier(other)).id, null), n.s.actor);
    expect(await getConnectionProducts(second.id)).toMatchObject([{ listPrice: "2100.00", privatePrice: null, materialId: null }]);
    await savePrivatePrices(n.s.actor, n.connection.id, []);
    expect((await price(n))?.price).toBe("2100.00");
    // A company can only use its own products and its own customers.
    const rival = await company("Rival");
    await expect(savePrivatePrices(rival.actor, n.connection.id, [])).rejects.toThrow("not found");
    const foreign = await saveProduct(rival.actor, null, RICE);
    await expect(savePrivatePrices(n.s.actor, n.connection.id, [{ productId: foreign.id, price: 1 }])).rejects.toThrow("not found");
    await expect(saveProductLinks(n.r.actor, n.supplier.id, [{ productId: foreign.id, materialId: n.sugar.id }])).rejects.toThrow("not found");
  });

  it("adds the pack to the material, converts units, and never mixes up two packs of one name", async () => {
    const n = await network();
    const small = await saveProduct(n.s.actor, null, { ...RICE, name: "Rice 10", size: 10 });
    const loose = await saveProduct(n.s.actor, null, { ...RICE, name: "Loose spice", pack: "KG", size: 1 });
    const [flour, spice] = [await saveMaterial(
      n.r.actor, null, { name: "Flour", code: null, category: null, unit: "kg", storagePlace: null, isActive: true }, [{ name: "bag", size: 50 }],
    ), await newMaterial(n.r, "Spice", "g")];
    await saveProductLinks(n.r.actor, n.supplier.id, [
      { productId: small.id, materialId: flour.id }, { productId: loose.id, materialId: spice.id }, { productId: n.product.id, materialId: "new" },
    ]);
    expect((await getMaterial(n.r.tenant.id, flour.id))!.packs.map((p) => [p.name, Number(p.size)])).toEqual([["Bag 10 kg", 10], ["bag", 50]]);
    const prices = await getSupplierPrices(n.r.tenant.id);
    expect(prices.find((p) => p.materialId === spice.id)).toMatchObject({ unit: "kg", unitSize: "1000.0000" });
    expect((await getConnectionProducts(n.connection.id)).find((p) => p.product.id === n.product.id)?.material).toBe("Basmati rice");
    const oil = await newMaterial(n.r, "Oil", "l");
    await expect(saveProductLinks(n.r.actor, n.supplier.id, [{ productId: n.product.id, materialId: oil.id }])).rejects.toThrow("sold in kg");
    await expect(
      saveProductLinks(n.r.actor, n.supplier.id, [{ productId: n.product.id, materialId: flour.id }, { productId: small.id, materialId: flour.id }]),
    ).rejects.toThrow("two products");
    // The failed saves changed nothing.
    expect((await getConnectionProducts(n.connection.id)).filter((p) => p.materialId)).toHaveLength(3);
  });

  it("keeps a pack that is in use, and refuses unit names as packs", async () => {
    const n = await network();
    await expect(saveProduct(n.s.actor, n.product.id, { ...RICE, size: 20 })).rejects.toThrow("already use this pack");
    expect((await saveProduct(n.s.actor, n.product.id, { ...RICE, price: 2200 })).price).toBe("2200.00");
    await expect(saveProduct(n.s.actor, null, { ...RICE, pack: "kg", size: 5 })).rejects.toThrow("is a unit");
  });
});

describe("answers", () => {
  it("shows an order to its supplier only after it is sent, and never to another company", async () => {
    const n = await network();
    const draft = await savePurchaseOrder(TZ, n.r.actor, null, {
      supplierId: n.supplier.id, lines: [{ materialId: n.rice.id, unit: "Bag", quantity: 1, price: 2000 }],
    });
    expect(await getSupplierOrders(n.s.organization.id)).toHaveLength(0);
    expect(await getSupplierOrder(n.s.organization.id, draft.id)).toBeNull();
    const orderId = await sentOrder(n);
    const rival = await company("Rival");
    expect(await getSupplierOrder(rival.organization.id, orderId)).toBeNull();
    await expect(rejectOrder(rival.actor, orderId, "no")).rejects.toThrow("not found");
    await expect(answerOrder(rival.actor, orderId, { lines: [], promisedOn: null, note: null })).rejects.toThrow("not found");
  });

  it("accepts at once when nothing changed", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    expect((await answer(n, orderId)).supplierStatus).toBe("accepted");
    expect(await mailsTo(n.r.user.email!, "accepted order")).toBe(1);
  });

  it("does not agree to an offer that changed meanwhile", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    const first = await answer(n, orderId, [9, 2000]);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await answer(n, orderId, [9, 2400]);
    await expect(agreeToOffer(n.r.actor, orderId, first.answeredAt!.toISOString())).rejects.toThrow("changed the offer again");
    await agreeToOffer(n.r.actor, orderId, second.answeredAt!.toISOString());
    const found = await getPurchaseOrder(n.r.outlet.id, orderId);
    expect(found!.lines[0].line).toMatchObject({ quantity: "9.000", price: "2400.00", requestedQuantity: "10.000", requestedPrice: "2000.00", offeredPrice: null });
    await expect(agreeToOffer(n.r.actor, orderId, second.answeredAt!.toISOString())).rejects.toThrow("no change");
  });

  it("asks someone who may approve it when the order gets more expensive", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    const at = (await answer(n, orderId, [10, 2100])).answeredAt!.toISOString();
    await expect(agreeToOffer(n.r.actor, orderId, at, 0)).rejects.toThrow("manager or owner");
    await expect(agreeToOffer(n.r.actor, orderId, at, 21_000)).rejects.toThrow("ask the owner");
    await agreeToOffer(n.r.actor, orderId, at, 22_000);
    const cheaper = await sentOrder(n);
    await agreeToOffer(n.r.actor, cheaper, (await answer(n, cheaper, [10, 1900])).answeredAt!.toISOString(), 0);
  });

  it("drops a line the supplier cannot deliver, and the order still completes", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    await expect(answer(n, orderId, [0, 2000], [0, 45])).rejects.toThrow("Reject the order");
    await agreeToOffer(n.r.actor, orderId, (await answer(n, orderId, [10, 2000], [0, 45])).answeredAt!.toISOString());
    const delivery = await deliver(n, orderId, 10, 0);
    await receive(n, orderId, delivery.id, [10, 0], [0, 0]);
    expect((await status(orderId)).status).toBe("received");
  });

  it("can be rejected until goods are packed", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    await answer(n, orderId);
    const delivery = await deliver(n, orderId, 1, 0, false);
    await expect(rejectOrder(n.s.actor, orderId, "No stock")).rejects.toThrow("already packed");
    await expect(answer(n, orderId, [5, 2000])).rejects.toThrow("already packed");
    await cancelDelivery(n.s.actor, delivery.id, "Van broke down");
    await rejectOrder(n.s.actor, orderId, "No stock");
    const order = await status(orderId);
    expect(order).toMatchObject({ status: "cancelled", supplierStatus: "rejected", closeReason: "Fresh Foods rejected it: No stock" });
    expect(networkStatus(order, "restaurant")?.label).toBe("Rejected by the supplier");
    await expect(answer(n, orderId)).rejects.toThrow("cancelled");
    await expect(deliver(n, orderId, 1, 0)).rejects.toThrow("not agreed");
  });

  it("warns above the credit limit, counting open orders, and lets the supplier decide", async () => {
    const n = await network();
    await saveTerms(n.s.actor, n.connection.id, { creditLimit: 30_000, paymentDays: 7 });
    const [first, second] = [await sentOrder(n), await sentOrder(n)];
    await answer(n, first);
    // Answering the same order again does not count it twice.
    await answer(n, first);
    await expect(answer(n, second)).rejects.toThrow("₹11,800 over the credit limit");
    await recordPayment(n.s.actor, n.connection.id, { amount: 11_800, method: "upi", reference: null, paidOn: TODAY });
    await answer(n, second);
    const third = await sentOrder(n);
    await expect(answer(n, third)).rejects.toThrow("over the credit limit");
    await answer(n, third, undefined, undefined, true);
  });
});

describe("deliveries", () => {
  it("never packs more than was ordered, also when two people pack at once", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    await answer(n, orderId);
    await expect(deliver(n, orderId, 11, 0)).rejects.toThrow("Only 10 Bag");
    const both = await Promise.allSettled([deliver(n, orderId, 6, 0), deliver(n, orderId, 6, 0)]);
    expect(both.filter((d) => d.status === "fulfilled")).toHaveLength(1);
    await expect(deliver(n, orderId, 0, 0)).rejects.toThrow("Enter what");
  });

  it("makes one delivery when a request is sent twice", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    await answer(n, orderId);
    const { rice } = await lineIds(n, orderId);
    const input = { lines: [{ orderLineId: rice, quantity: 2 }], driverName: null, driverPhone: null, vehicle: null, note: null, requestKey: crypto.randomUUID() };
    const [a, b] = await Promise.all([createDelivery(n.s.actor, orderId, input), createDelivery(n.s.actor, orderId, input)]);
    expect(a.id).toBe(b.id);
  });

  it("is received once, against its own paper, at the agreed price", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    await answer(n, orderId);
    const delivery = await deliver(n, orderId, 5, 20);
    await expect(receive(n, orderId, undefined, [5, 0], [20, 0])).rejects.toThrow("is still open");
    await expect(receive(n, orderId, delivery.id, [5, 1], [20, 0])).rejects.toThrow("delivery note says 5 Bag");
    const other = await sentOrder(n);
    await expect(receive(n, other, delivery.id, [1, 0], [0, 0])).rejects.toThrow("delivery was not found");
    // A price typed into the request is ignored.
    const receipt = await receiveGoods(TZ, n.r.actor, {
      purchaseOrderId: orderId, deliveryId: delivery.id, lines: [{ materialId: n.rice.id, unit: "Bag", quantity: 5, price: 1 }],
    });
    expect(receipt.total).toBe("10000.00");
    await expect(receive(n, orderId, delivery.id, [1, 0], [0, 0])).rejects.toThrow("already received");
    await expect(cancelDelivery(n.s.actor, delivery.id, "oops")).rejects.toThrow("already received");
  });

  it("waits again after the receipt is undone, and both sides and stock agree", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    await answer(n, orderId);
    const delivery = await deliver(n, orderId, 10, 20);
    const receipt = await receive(n, orderId, delivery.id, [1, 9], [20, 0]);
    await undoReceipt(n.r.actor, receipt.id, "Typed wrongly");
    expect(await inStock(n, n.rice.id)).toBe(0);
    expect((await getDeliveriesOfOrder(orderId))[0].delivery.status).toBe("on_the_way");
    await receive(n, orderId, delivery.id, [9, 1], [20, 0]);
    expect(await inStock(n, n.rice.id)).toBe(225);
  });

  it("notes goods that came without a delivery note, and takes the note back with the receipt", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    const receipt = await receive(n, orderId, undefined, [4, 1], [0, 0]);
    expect((await status(orderId)).supplierStatus).toBe("accepted");
    const [{ delivery, lines }] = await getDeliveriesOfOrder(orderId);
    expect(delivery).toMatchObject({ status: "received", byRestaurant: true });
    expect(lines.map((l) => [l.line.quantity, l.line.acceptedQuantity])).toEqual([["5.000", "4.000"]]);
    await undoReceipt(n.r.actor, receipt.id, "Wrong order");
    expect((await getDeliveriesOfOrder(orderId))[0].delivery.status).toBe("cancelled");
  });

  it("does not let the restaurant cancel while goods are on the road", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    await answer(n, orderId);
    const delivery = await deliver(n, orderId, 10, 20, false);
    // Not visible to the restaurant before it leaves.
    expect(await getDelivery({ outletId: n.r.outlet.id }, delivery.id)).toBeNull();
    await sendDelivery(n.s.actor, delivery.id);
    expect(await getDelivery({ outletId: n.r.outlet.id }, delivery.id)).not.toBeNull();
    expect(await getDelivery({ outletId: (await makeRestaurant()).outlet.id }, delivery.id)).toBeNull();
    await expect(endPurchaseOrder(n.r.actor, orderId, "Too late")).rejects.toThrow("on the way");
    await cancelDelivery(n.s.actor, delivery.id, "Turned back");
    await deliver(n, orderId, 1, 0, false);
    await endPurchaseOrder(n.r.actor, orderId, "Too late");
    expect((await getDeliveriesOfOrder(orderId)).every((d) => d.delivery.status === "cancelled")).toBe(true);
    expect(await mailsTo(n.s.user.email, "ended order")).toBe(1);
  });
});

describe("money", () => {
  const invoice = (n: Network, deliveryId: string, more = {}) => createBill(n.s.actor, deliveryId, "invoice", { note: null, ...more });
  const credit = (n: Network, deliveryId: string) => createBill(n.s.actor, deliveryId, "credit_note", { note: "Torn" });

  it("splits GST out of prices so that everything adds up", () => {
    expect(splitGst([{ amount: 10500, gstRate: 0.05 }], true)).toEqual({ taxable: 10000, cgst: 250, sgst: 250, igst: 0, total: 10500 });
    expect(splitGst([{ amount: 11800, gstRate: 0.18 }, { amount: 999, gstRate: 0 }], false)).toEqual({ taxable: 10999, cgst: 0, sgst: 0, igst: 1800, total: 12799 });
    for (let amount = 1; amount < 500; amount += 7) {
      const s = splitGst([{ amount, gstRate: 0.12 }], true);
      expect(s.taxable + s.cgst + s.sgst).toBe(amount);
    }
  });

  it("invoices what was sent, then gives back what was not accepted, to the paisa", async () => {
    const n = await network();
    await db.update(supplierOrganizations).set({ gstin: "29ABCDE1234F1Z5", stateCode: "29" }).where(eq(supplierOrganizations.id, n.s.organization.id));
    const orderId = await sentOrder(n);
    await answer(n, orderId);
    const delivery = await deliver(n, orderId, 10, 20);
    const [, sugar] = (await getDeliveriesOfOrder(orderId))[0].lines;
    const [riceLine] = (await getDeliveriesOfOrder(orderId))[0].lines;
    const key = crypto.randomUUID();
    const rates = { gstRates: { [riceLine.line.id]: "0.0500", [sugar.line.id]: "0.1800" }, requestKey: key };
    const [bill, again] = await Promise.all([invoice(n, delivery.id, rates), invoice(n, delivery.id, rates)]);
    expect(again.id).toBe(bill.id);
    expect(bill).toMatchObject({ total: "20900.00", dueOn: addDays(TODAY, 7), igst: "0.00", number: expect.stringMatching(/^INV\/\d\d-\d\d\/0001$/) });
    expect(Number(bill.taxable) + Number(bill.cgst) + Number(bill.sgst)).toBeCloseTo(20900);
    await expect(invoice(n, delivery.id)).rejects.toThrow("already invoiced");
    await expect(credit(n, delivery.id)).rejects.toThrow("nothing to give back");

    const receipt = await receive(n, orderId, delivery.id, [8, 2], [20, 0]);
    const note = await credit(n, delivery.id);
    expect(note).toMatchObject({ total: "4000.00", invoiceId: bill.id, kind: "credit_note" });
    expect((await getBill({ tenantId: n.r.tenant.id }, note.id))!.lines).toMatchObject([{ gstRate: "0.0500", hsnCode: "1006", quantity: "2.000" }]);
    expect(await balance(n)).toMatchObject({ due: 1_690_000, late: 0 });

    // Counted again: only one bag was bad, so one more is invoiced.
    await undoReceipt(n.r.actor, receipt.id, "Counted wrongly");
    await receive(n, orderId, delivery.id, [9, 1], [20, 0]);
    expect((await invoice(n, delivery.id)).total).toBe("2000.00");
    expect((await balance(n)).due).toBe(1_890_000);
    const open = await getOpenAmounts(await getDeliveriesOfOrder(orderId));
    expect(open.get(delivery.id)).toEqual({ invoice: [], credit_note: [] });
  });

  it("gives everything back when an invoiced delivery is cancelled", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    await answer(n, orderId);
    const delivery = await deliver(n, orderId, 3, 0.333);
    await invoice(n, delivery.id);
    await cancelDelivery(n.s.actor, delivery.id, "Flood");
    await credit(n, delivery.id);
    expect((await balance(n)).due).toBe(0);
  });

  it("counts what is agreed but not invoiced against the credit, without counting anything twice", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    expect((await balance(n)).used).toBe(0);
    await answer(n, orderId);
    expect(await balance(n)).toMatchObject({ due: 0, notInvoiced: 2_090_000, used: 2_090_000 });
    const delivery = await deliver(n, orderId, 5, 20);
    await invoice(n, delivery.id);
    expect(await balance(n)).toMatchObject({ due: 1_090_000, notInvoiced: 1_000_000, used: 2_090_000 });
    await receive(n, orderId, delivery.id, [5, 0], [20, 0]);
    await endPurchaseOrder(n.r.actor, orderId, "Enough");
    expect(await balance(n)).toMatchObject({ due: 1_090_000, notInvoiced: 0, used: 1_090_000 });
  });

  it("frees the credit again when an agreed order is cancelled", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    await answer(n, orderId);
    expect((await balance(n)).used).toBe(2_090_000);
    await endPurchaseOrder(n.r.actor, orderId, "Party called off");
    expect((await balance(n)).used).toBe(0);
  });

  it("counts a payment after the supplier confirms it, and shows a reversal as its own line", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    await answer(n, orderId);
    await invoice(n, (await deliver(n, orderId, 1, 0)).id);
    const pay = (amount: number) => ({ amount, method: "bank" as const, reference: "UTR1", paidOn: TODAY });
    const said = await reportPayment(n.r.actor, n.connection.id, pay(500));
    expect((await balance(n)).due).toBe(200_000);
    await decidePayment(n.s.actor, said.id, null);
    await expect(decidePayment(n.s.actor, said.id, null)).rejects.toThrow("already answered");
    expect((await balance(n)).due).toBe(150_000);
    const refused = await reportPayment(n.r.actor, n.connection.id, pay(700));
    await decidePayment(n.s.actor, refused.id, "Not in the bank");
    await reversePayment(n.s.actor, said.id, "Cheque bounced");
    await expect(reversePayment(n.s.actor, said.id, "again")).rejects.toThrow("does not count");
    const statement = await getStatement(n.connection.id);
    expect(statement.rows.map((r) => [r.amount, r.balance])).toEqual([[200_000, 200_000], [-50_000, 150_000], [50_000, 200_000]]);
    expect(statement.rows.at(-1)!.balance).toBe(statement.balance.due);
    await expect(reportPayment(n.r.actor, n.connection.id, { ...pay(5), paidOn: addDays(TODAY, 1) })).rejects.toThrow("future");
  });

  it("says what is late, using payments for the oldest invoices first", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    await answer(n, orderId);
    const old = await invoice(n, (await deliver(n, orderId, 1, 0)).id);
    await db.execute(`UPDATE supplier_bills SET due_on = '${addDays(TODAY, -1)}' WHERE id = '${old.id}'`);
    await invoice(n, (await deliver(n, orderId, 2, 0)).id);
    expect(await balance(n)).toMatchObject({ due: 600_000, late: 200_000 });
    await recordPayment(n.s.actor, n.connection.id, { amount: 1500, method: "cash", reference: null, paidOn: TODAY });
    expect(await balance(n)).toMatchObject({ due: 450_000, late: 50_000 });
  });

  it("keeps papers and payments away from others", async () => {
    const n = await network();
    const orderId = await sentOrder(n);
    await answer(n, orderId);
    const delivery = await deliver(n, orderId, 1, 0);
    const bill = await invoice(n, delivery.id);
    const [rival, stranger] = [await company("Rival"), await makeRestaurant()];
    const pay = { amount: 5, method: "cash" as const, reference: null, paidOn: TODAY };
    const payment = await reportPayment(n.r.actor, n.connection.id, pay);
    expect(await getBill({ organizationId: rival.organization.id }, bill.id)).toBeNull();
    expect(await getBill({ tenantId: stranger.tenant.id }, bill.id)).toBeNull();
    expect(await getDelivery({ organizationId: rival.organization.id }, delivery.id)).toBeNull();
    expect(await getCustomer(rival.organization.id, n.connection.id)).toBeNull();
    for (const attempt of [
      () => createBill(rival.actor, delivery.id, "invoice", { note: null }),
      () => sendDelivery(rival.actor, delivery.id),
      () => cancelDelivery(rival.actor, delivery.id, "x"),
      () => recordPayment(rival.actor, n.connection.id, pay),
      () => decidePayment(rival.actor, payment.id, null),
      () => saveTerms(rival.actor, n.connection.id, { creditLimit: null, paymentDays: 0 }),
      () => endConnectionBySupplier(rival.actor, n.connection.id),
      () => reportPayment(stranger.actor, n.connection.id, pay),
      () => endConnectionByRestaurant(stranger.actor, n.connection.id),
      () => agreeToOffer(stranger.actor, orderId, ""),
      () => saveProduct(rival.actor, n.product.id, RICE),
    ]) {
      await expect(attempt()).rejects.toThrow("not found");
    }
  });
});

describe("the company", () => {
  it("lets an invited colleague in once, with the invited email only", async () => {
    const s = await company();
    const [mate, wrong] = [await makeUser(), await makeUser()];
    const token = await inviteColleague(s.actor, { email: mate.email, role: "staff" });
    await expect(acceptColleagueInvite(token, wrong.id)).rejects.toThrow("different email");
    await acceptColleagueInvite(token, mate.id);
    await expect(acceptColleagueInvite(token, mate.id)).rejects.toThrow("no longer valid");
    await expect(removeColleague(s.actor, s.user.id)).rejects.toThrow("yourself");
    await removeColleague(s.actor, mate.id);
    expect(await db.select().from(supplierUsers).where(eq(supplierUsers.organizationId, s.organization.id))).toHaveLength(1);
  });

  it("gets no orders while the platform has switched it off", async () => {
    const n = await network();
    const admin = await makeUser();
    await setOrganizationSuspended(admin.id, n.s.organization.id, "Fake papers");
    expect(await status(await sentOrder(n))).toMatchObject({ status: "sent", connectionId: null });
    await setOrganizationSuspended(admin.id, n.s.organization.id, null);
    expect(await status(await sentOrder(n))).toMatchObject({ connectionId: n.connection.id });
  });

  it("checks what is typed", () => {
    const details = {
      name: "X Foods", email: "a@b.in", phone: "+91 98765 43210", legalName: "", address: "", gstin: "29ABCDE1234F1Z5", stateCode: "29",
      deliveryAreas: "Indiranagar, 560038\nIndiranagar,", paymentDetails: "", invoicePrefix: "ff",
    };
    expect(organizationSchema.safeParse(details).success).toBe(false);
    expect(organizationSchema.safeParse({ ...details, address: "1 Road", stateCode: "27" }).success).toBe(false);
    expect(organizationSchema.parse({ ...details, address: "1 Road" })).toMatchObject({
      phone: "9876543210", deliveryAreas: ["Indiranagar", "560038"], invoicePrefix: "FF",
    });
    expect(organizationSchema.safeParse({ ...details, address: "1 Road", invoicePrefix: "CN" }).success).toBe(false);

    const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
    const form = new FormData();
    for (const [key, value] of [[`price:${a}`, "12.50"], [`price:${b}`, " "], [`other:${a}`, "x"], ["price", "9"]]) form.set(key, value);
    expect(privatePricesSchema.parse({ prices: rowsFrom(form, ["price"]) })).toEqual({ prices: [{ id: a, price: 12.5 }] });
    form.set(`price:${b}`, "-1");
    expect(privatePricesSchema.safeParse({ prices: rowsFrom(form, ["price"]) }).success).toBe(false);
    const delivery = { lines: [{ id: a, quantity: "", batch: "", expiresOn: "2027-02-31" }], driverName: "", driverPhone: "", vehicle: "", note: "" };
    expect(supplierDeliverySchema.safeParse(delivery).success).toBe(false);
    // What the form for a supplier's delivery sends: no price and no bill number.
    const lines = JSON.stringify([{ materialId: a, unit: "Bag", quantity: "7", rejectedQuantity: "1", batch: "B7", expiresOn: "2027-06-30" }]);
    expect(receiptSchema.safeParse({ note: "", requestKey: b, lines }).success).toBe(true);
  });
});
