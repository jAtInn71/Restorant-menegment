import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { orderItems, outlets, tables } from "@/db/schema";
import { acknowledgeTicket, getKitchenTickets } from "@/db/queries/kitchen";
import { getMenuItemById, saveMenuItem, saveModifierGroup } from "@/db/queries/menu";
import {
  addItems,
  advanceItems,
  cancelOrder,
  createOrder,
  getOpenOrders,
  getOrderById,
  getOrdersForTenant,
  setDiscount,
  voidItem,
} from "@/db/queries/orders";
import { issueBill } from "@/db/queries/billing";
import { deleteTable, updateTableStatus } from "@/db/queries/tables";
import { insertOrder, makeDish, makeOutlet, makeRestaurant } from "./helpers";

const TZ = "Asia/Kolkata";
type Restaurant = Awaited<ReturnType<typeof makeRestaurant>>;
const seat = (r: Restaurant, quantity = 1, requestKey?: string) =>
  createOrder(r.tenant, {
    outletId: r.outlet.id, source: "staff", openedBy: r.user.id, orderType: "dine_in", tableId: r.table.id,
    items: [{ menuItemId: r.dish.id, quantity }], requestKey,
  });
const takeaway = (r: Restaurant, items: Parameters<typeof createOrder>[1]["items"]) =>
  createOrder(r.tenant, { outletId: r.outlet.id, source: "online", orderType: "takeaway", items });
const tableStatus = async (r: Restaurant) =>
  (await db.select().from(tables).where(eq(tables.id, r.table.id)))[0].status;

describe("the list of open orders", () => {
  it("shows what is ready to serve and whether the bill is made", async () => {
    const r = await makeRestaurant();
    const order = await seat(r);
    const row = async () => (await getOpenOrders(r.outlet.id))[0];
    expect(await row()).toMatchObject({ readyCount: 0, hasBill: false });
    await advanceItems(r.actor, order.id, "ready");
    await issueBill(r.tenant, r.actor, order.id);
    expect(await row()).toMatchObject({ readyCount: 1, hasBill: true });
  });
});

describe("creating an order", () => {
  it("prices from the menu and adds tax", async () => {
    const r = await makeRestaurant();
    const dish = await makeDish(r.tenant.id, "99.99");
    const order = await takeaway(r, [{ menuItemId: dish.id, quantity: 3 }]);
    expect(order).toMatchObject({ subtotal: "299.97", tax: "15.00", total: "314.97", paymentStatus: "pending", status: "pending" });
  });

  it.each([-1, 0, 0.5, 100, NaN, "2" as unknown as number])("rejects quantity %s", async (quantity) => {
    const r = await makeRestaurant();
    await expect(takeaway(r, [{ menuItemId: r.dish.id, quantity }])).rejects.toThrow("invalid item or quantity");
    expect(await getOrdersForTenant(r.tenant.id)).toHaveLength(0);
  });

  it("rejects an empty cart, a sold-out dish, and another restaurant's dish, outlet or table", async () => {
    const [r, other] = [await makeRestaurant(), await makeRestaurant()];
    const soldOut = await makeDish(r.tenant.id, "10", { isAvailable: false });
    await expect(takeaway(r, [])).rejects.toThrow();
    for (const dish of [soldOut, other.dish]) {
      await expect(takeaway(r, [{ menuItemId: dish.id, quantity: 1 }])).rejects.toThrow("available");
    }
    await expect(seat({ ...r, outlet: other.outlet })).rejects.toThrow("outlet was not found");
    await expect(seat({ ...r, table: other.table })).rejects.toThrow("table was not found");
  });

  it("makes one order when the same request arrives twice at once", async () => {
    const r = await makeRestaurant();
    const [a, b] = await Promise.all([seat(r, 1, "same-request"), seat(r, 1, "same-request")]);
    expect(a.id).toBe(b.id);
    expect(await getOrdersForTenant(r.tenant.id)).toHaveLength(1);
  });

  it("refuses online orders at a paused outlet but lets staff continue", async () => {
    const r = await makeRestaurant();
    await db.update(outlets).set({ acceptingOrders: false }).where(eq(outlets.id, r.outlet.id));
    await expect(takeaway(r, [{ menuItemId: r.dish.id, quantity: 1 }])).rejects.toThrow("not taking online orders");
    expect((await seat(r)).status).toBe("pending");
  });
});

describe("sizes and add-ons", () => {
  async function withOptions() {
    const r = await makeRestaurant();
    const group = await saveModifierGroup(r.tenant.id, null, {
      name: "Toppings", minSelect: 1, maxSelect: 2,
      options: [{ name: "Cheese", price: 30 }, { name: "Olives", price: 20.5 }, { name: "Corn", price: 0 }],
    });
    await saveMenuItem(r.tenant.id, r.dish.id, { name: "Pizza", price: "100" }, [{ name: "Half", price: 60 }, { name: "Full", price: 110 }], [group.id]);
    const dish = (await getMenuItemById(r.tenant.id, r.dish.id))!;
    const [cheese, olives, corn] = dish.groups[0].options.map((o) => o.id);
    return { ...r, group, dish, full: dish.variants[1].id, cheese, olives, corn };
  }

  it("charges the chosen size plus add-ons and keeps a copy of the names", async () => {
    const r = await withOptions();
    const order = await takeaway(r, [{ menuItemId: r.dish.id, variantId: r.full, modifierIds: [r.cheese, r.olives], quantity: 2 }]);
    expect(order.subtotal).toBe("321.00");
    const [line] = (await getOrderById(r.tenant.id, order.id))!.items;
    expect(line).toMatchObject({ nameSnapshot: "Pizza (Full)", priceSnapshot: "160.50" });
    expect(line.modifiers.map((m) => m.name).sort()).toEqual(["Cheese", "Olives"]);
  });

  it("rejects a missing size, too few or too many add-ons, and an add-on from elsewhere", async () => {
    const [r, other] = [await withOptions(), await withOptions()];
    const line = (over: object) => takeaway(r, [{ menuItemId: r.dish.id, variantId: r.full, modifierIds: [r.cheese], quantity: 1, ...over }]);
    await expect(line({ variantId: undefined })).rejects.toThrow("Choose a size");
    await expect(line({ variantId: other.full })).rejects.toThrow("Choose a size");
    await expect(line({ modifierIds: [] })).rejects.toThrow("Toppings");
    await expect(line({ modifierIds: [r.cheese, r.olives, r.corn] })).rejects.toThrow("Toppings");
    await expect(line({ modifierIds: [r.cheese, other.cheese] })).rejects.toThrow("not available");
  });

  it("keeps a size's id when only its price changes", async () => {
    const r = await withOptions();
    await saveMenuItem(r.tenant.id, r.dish.id, { name: "Pizza", price: "100" }, [{ name: "Full", price: 120 }], []);
    expect((await getMenuItemById(r.tenant.id, r.dish.id))!.variants).toMatchObject([{ id: r.full, price: "120.00" }]);
  });
});

describe("a table's order", () => {
  it("collects rounds, each as its own kitchen ticket, and allows only one open order", async () => {
    const r = await makeRestaurant();
    const order = await seat(r);
    expect(await tableStatus(r)).toBe("occupied");
    await Promise.all(["round-two-a", "round-two-a"].map((key) =>
      addItems(r.tenant, r.actor, order.id, [{ menuItemId: r.dish.id, quantity: 2, note: "less spicy" }], key)));
    const tickets = await getKitchenTickets(r.outlet.id);
    expect(tickets.map((t) => [t.ticket.number, t.items[0].quantity, t.items[0].note])).toEqual([[1, 1, null], [2, 2, "less spicy"]]);
    expect((await getOrderById(r.tenant.id, order.id))!.order.subtotal).toBe("300.00");
    await expect(seat(r)).rejects.toThrow("already has an open order");
  });

  it("keeps its open order when a table is deleted or freed by hand", async () => {
    const r = await makeRestaurant();
    await seat(r);
    await expect(deleteTable(r.actor, r.table.id)).rejects.toThrow("open order");
    await expect(updateTableStatus(r.actor, r.table.id, "available")).rejects.toThrow("open order");
  });

  it("cannot be opened twice at the same moment", async () => {
    const r = await makeRestaurant();
    const results = await Promise.allSettled([seat(r), seat(r)]);
    expect(results.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("follows its items through the kitchen, and a new round reopens a ready order", async () => {
    const r = await makeRestaurant();
    const { id } = await seat(r);
    expect(await advanceItems(r.actor, id, "served")).toBeNull();
    expect((await advanceItems(r.actor, id, "preparing"))?.status).toBe("preparing");
    expect((await advanceItems(r.actor, id, "ready"))?.status).toBe("ready");
    expect(await advanceItems(r.actor, id, "preparing")).toBeNull();
    expect((await addItems(r.tenant, r.actor, id, [{ menuItemId: r.dish.id, quantity: 1 }])).status).toBe("preparing");
    expect(await getKitchenTickets(r.outlet.id)).toHaveLength(1);
    await advanceItems(r.actor, id, "ready");
    // Served but unpaid stays open.
    expect((await advanceItems(r.actor, id, "served"))?.status).toBe("ready");
  });

  it("voids part of a line, tells the kitchen, and lowers the total", async () => {
    const r = await makeRestaurant();
    const { id } = await seat(r, 3);
    const [line] = (await getOrderById(r.tenant.id, id))!.items;
    await expect(voidItem(TZ, r.actor, id, line.id, 4, "mistake")).rejects.toThrow("from 1 to 3");
    expect((await voidItem(TZ, r.actor, id, line.id, 1, "mistake")).subtotal).toBe("200.00");
    const cancel = (await getKitchenTickets(r.outlet.id)).find((t) => t.ticket.kind === "cancel")!;
    expect(cancel.items).toMatchObject([{ quantity: 1, voidReason: "mistake" }]);
    await acknowledgeTicket(r.outlet.id, cancel.ticket.id);
    expect((await getKitchenTickets(r.outlet.id)).map((t) => t.ticket.kind)).toEqual(["new"]);

    expect((await voidItem(TZ, r.actor, id, line.id, 2, "guest left")).status).toBe("cancelled");
    expect(await tableStatus(r)).toBe("available");
  });

  it("frees the table when cancelled and cannot be changed afterwards", async () => {
    const r = await makeRestaurant();
    const { id } = await seat(r);
    expect((await cancelOrder(TZ, r.actor, id, "guest left")).status).toBe("cancelled");
    expect(await tableStatus(r)).toBe("available");
    await expect(addItems(r.tenant, r.actor, id, [{ menuItemId: r.dish.id, quantity: 1 }])).rejects.toThrow("closed");
    expect(await advanceItems(r.actor, id, "ready")).toBeNull();
  });
});

describe("discounts", () => {
  it("stops a cashier above the limit and leaves the order unchanged", async () => {
    const r = await makeRestaurant();
    const { id } = await seat(r);
    await expect(setDiscount(r.actor, id, { type: "amount", value: 10.01, reason: "regular" }, 10)).rejects.toThrow("up to 10%");
    expect((await getOrderById(r.tenant.id, id))!.order.discount).toBe("0.00");
    expect(await setDiscount(r.actor, id, { type: "percent", value: 10, reason: "regular" }, 10)).toMatchObject({
      discount: "10.00", tax: "4.50", total: "94.50",
    });
    expect(await setDiscount(r.actor, id, null)).toMatchObject({ discount: "0.00", total: "105.00" });
  });
});

it("is out of reach for another restaurant and another outlet", async () => {
  const [r, other] = [await makeRestaurant(), await makeRestaurant()];
  const { id } = await seat(r);
  const branch = await makeOutlet(r.tenant.id, "B");
  const [item] = await db.select().from(orderItems).where(eq(orderItems.orderId, id));
  for (const actor of [other.actor, { ...r.actor, outletId: branch.id }]) {
    await expect(advanceItems(actor, id, "preparing")).rejects.toThrow("not found");
    await expect(voidItem(TZ, actor, id, item.id, 1, "nope")).rejects.toThrow("not found");
    await expect(cancelOrder(TZ, actor, id, "nope")).rejects.toThrow("not found");
  }
  expect(await getOrderById(other.tenant.id, id)).toBeNull();
});

it("pages through orders newest first without gaps or repeats", async () => {
  const r = await makeRestaurant();
  const createdAt = new Date(); // identical times prove the order is still stable
  const made = [];
  for (let i = 0; i < 5; i++) made.push((await insertOrder(r.outlet.id, r.tenant.id, { createdAt })).id);
  const pages = [];
  for (const offset of [0, 2, 4]) pages.push(await getOrdersForTenant(r.tenant.id, { limit: 2, offset }));
  expect(pages.map((p) => p.length)).toEqual([2, 2, 1]);
  expect(pages.flat().map((o) => o.id).sort()).toEqual(made.sort());
});
