import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { orderItems, stockBalances, stockMovements, tenants } from "@/db/schema";
import { getMaterial, saveMaterial, saveStockLevels } from "@/db/queries/materials";
import { getMenuItems, saveMenuItem, saveModifierGroup } from "@/db/queries/menu";
import { addItems, advanceItems, cancelOrder, createOrder, getOrderById, voidItem } from "@/db/queries/orders";
import {
  approvePurchaseOrder, endPurchaseOrder, getPurchaseOrder, getPurchaseReport, getSupplier, markPurchaseOrderSent,
  receiveGoods, savePurchaseOrder, saveSupplier, undoReceipt, type ReceiptInput,
} from "@/db/queries/purchases";
import { getDishCosts, getRecipe, saveRecipe } from "@/db/queries/recipes";
import {
  findBalanceErrors, getMovements, getShortDishes, getStock, getStockAlerts, getStockReport, recordWaste, setOpeningStock,
  stockPeriod, undoWaste,
} from "@/db/queries/stock";
import { decideStockCount, getStockCount, getStockCounts, submitStockCount } from "@/db/queries/stock-counts";
import { businessDate } from "@/db/tx";
import { issue, lineAmount, receive, relatedUnits, replay, to4, type StockKind, type StockUnit } from "@/lib/stock";
import { makeDish, makeOutlet, makeRestaurant } from "./helpers";

const TZ = "Asia/Kolkata";
type Restaurant = Awaited<ReturnType<typeof makeRestaurant>>;

const material = (r: Restaurant, name = "Rice", unit: StockUnit = "kg", packs: { name: string; size: number }[] = []) =>
  saveMaterial(r.actor, null, { name, code: null, category: null, unit, storagePlace: null, isActive: true }, packs);
const buy = (r: Restaurant, materialId: string, quantity: number, price: number, more: Partial<ReceiptInput> = {}) =>
  receiveGoods(TZ, r.actor, { lines: [{ materialId, unit: "kg", quantity, price }], ...more });
const level = async (r: Restaurant, materialId: string, outletId = r.outlet.id) => {
  const [row] = await getStock(r.tenant.id, outletId, { materialId });
  return { quantity: row.quantity, value: Number(row.value.toFixed(2)) };
};
const order = (r: Restaurant, quantity = 1, menuItemId = r.dish.id) =>
  createOrder(r.tenant, {
    outletId: r.outlet.id, source: "staff", orderType: "takeaway", items: [{ menuItemId, quantity }],
  });
const report = async (r: Restaurant, materialId: string) => {
  const today = businessDate(TZ);
  return (await getStockReport(r.outlet.id, stockPeriod(TZ, today, today))).find((m) => m.id === materialId)!;
};
/** Rice at ₹40 a kilo, 10 kg in stock, 200 g in every dish. */
async function kitchen() {
  const r = await makeRestaurant();
  const rice = await material(r);
  await buy(r, rice.id, 10, 40);
  await saveRecipe(r.actor, "dish", r.dish.id, [{ materialId: rice.id, quantity: 200, unit: "g" }]);
  return { ...r, rice };
}
const balanced = async (r: Restaurant) => expect(await findBalanceErrors(r.outlet.id)).toEqual([]);

describe("stock arithmetic", () => {
  it("averages prices and empties to exactly zero", () => {
    let level = receive({ quantity: 0, value: 0, unitCost: 0 }, to4(3), to4(100)).level;
    level = receive(level, to4(1), to4(60)).level;
    expect(level.unitCost).toBeCloseTo(40);
    for (const part of [1.3333, 1.3333, 1.3334]) level = issue(level, to4(part)).level;
    expect(level).toMatchObject({ quantity: 0, value: 0 });
  });

  it("corrects the guessed cost once goods sold below zero are bought", () => {
    let level = receive({ quantity: 0, value: 0, unitCost: 0 }, to4(1), to4(40)).level;
    level = issue(level, to4(3)).level;
    expect(level).toMatchObject({ quantity: to4(-2), value: to4(-80) });
    const bought = receive(level, to4(10), to4(500));
    expect(bought.level).toMatchObject({ quantity: to4(8), value: to4(400), unitCost: 50 });
    expect(bought.correction).toBe(to4(-20));
  });

  it("always adds up over thousands of random movements", () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let level = { quantity: 0, value: 0, unitCost: 0 };
    let [quantity, value] = [0, 0];
    const log: { kind: StockKind; quantity: number; value: number }[] = [];
    for (let i = 0; i < 5000; i++) {
      const q = 1 + Math.floor(random() * 50_000);
      if (random() < 0.4) {
        const v = Math.floor(random() * 5_000_000);
        const r = receive(level, q, v);
        level = r.level;
        quantity += q;
        value += v + r.correction;
        log.push({ kind: "purchase", quantity: q, value: v });
      } else {
        const r = issue(level, q);
        level = r.level;
        quantity -= q;
        value -= r.value;
        log.push({ kind: "sale", quantity: -q, value: -r.value });
      }
      expect(level.quantity).toBe(quantity);
      expect(level.value).toBe(value);
      if (quantity > 0) expect(level.value).toBeGreaterThanOrEqual(0);
      if (quantity === 0) expect(level.value).toBe(0);
    }
    expect(replay(log)).toEqual(level);
  });

  it("converts units and amounts exactly", () => {
    expect(relatedUnits("kg")).toEqual([{ name: "kg", size: 1 }, { name: "g", size: 0.001 }]);
    expect(relatedUnits("ml")).toEqual([{ name: "ml", size: 1 }, { name: "l", size: 1000 }]);
    expect(lineAmount("2.675", "19.99")).toBe(5347);
    expect(lineAmount(1.005, 100)).toBe(10050);
  });
});

describe("the main promise: buy, sell, waste, count", () => {
  it("gives a correct difference and a cost and profit for the dish", async () => {
    const r = await kitchen();
    const o = await order(r, 5);
    expect(await level(r, r.rice.id)).toEqual({ quantity: 10, value: 400 });
    await advanceItems(r.actor, o.id, "preparing");
    expect(await level(r, r.rice.id)).toEqual({ quantity: 9, value: 360 });

    await recordWaste(r.actor, { target: { materialId: r.rice.id }, quantity: 500, unit: "g", reason: "spoiled" });
    expect(await level(r, r.rice.id)).toEqual({ quantity: 8.5, value: 340 });

    const count = await submitStockCount(r.actor, [{ materialId: r.rice.id, counted: 8.2 }]);
    const { lines } = (await getStockCount(r.outlet.id, count.id))!;
    expect([lines[0].line.expected, lines[0].line.counted]).toEqual(["8.5000", "8.2000"]);
    expect(await level(r, r.rice.id)).toEqual({ quantity: 8.5, value: 340 });
    const [listed] = await getStockCounts(r.outlet.id);
    expect([listed.materials, Number(listed.differenceValue)]).toEqual([1, -12]);
    await decideStockCount(r.actor, count.id, true);
    expect(await level(r, r.rice.id)).toEqual({ quantity: 8.2, value: 328 });

    expect(await report(r, r.rice.id)).toMatchObject({
      bought: { quantity: 10, value: 400 },
      expected: { quantity: 1, value: 40 },
      waste: { quantity: 0.5, value: 20 },
      unexplained: { quantity: 0.3, value: 12 },
      actual: { quantity: 1.8, value: 72 },
      end: { quantity: 8.2, value: 328 },
      counted: true,
    });
    const { dishes } = await getDishCosts(r.tenant, r.outlet.id);
    expect(dishes[0]).toMatchObject({ price: 100, net: 100, hasRecipe: true, unpriced: [], sold: 5 });
    expect(dishes[0].cost).toBeCloseTo(8);
    expect(dishes[0].profit).toBeCloseTo(92);
    await balanced(r);
  });

  it("works profit out without the tax when prices include it", async () => {
    const r = await kitchen();
    await db.update(tenants).set({ pricesIncludeTax: true }).where(eq(tenants.id, r.tenant.id));
    const { dishes } = await getDishCosts({ ...r.tenant, pricesIncludeTax: true }, r.outlet.id);
    expect(dishes[0].net).toBeCloseTo(95.24);
    expect(dishes[0].profit).toBeCloseTo(87.24);
  });
});

describe("stock used by orders", () => {
  it("counts an item once, however it moves through the kitchen", async () => {
    const r = await kitchen();
    const o = await order(r, 5);
    await Promise.all([1, 2, 3, 4].map(() => advanceItems(r.actor, o.id, "preparing")));
    await advanceItems(r.actor, o.id, "ready");
    await advanceItems(r.actor, o.id, "served");
    expect((await level(r, r.rice.id)).quantity).toBe(9);
    // Straight to ready, skipping "preparing", still uses the material.
    await advanceItems(r.actor, (await order(r, 5)).id, "ready");
    expect((await level(r, r.rice.id)).quantity).toBe(8);
  });

  it("uses only what a ticket or item started", async () => {
    const r = await kitchen();
    const o = await order(r, 1);
    await addItems(r.tenant, r.actor, o.id, [{ menuItemId: r.dish.id, quantity: 10 }]);
    const { items } = (await getOrderById(r.tenant.id, o.id))!;
    await advanceItems(r.actor, o.id, "preparing", { itemId: items.find((i) => i.quantity === 1)!.id });
    expect((await level(r, r.rice.id)).quantity).toBe(9.8);
  });

  it("changes nothing when an order is cancelled before cooking", async () => {
    const r = await kitchen();
    const o = await order(r, 5);
    await cancelOrder(TZ, r.actor, o.id, "changed mind");
    expect((await level(r, r.rice.id)).quantity).toBe(10);
    expect(await getMovements(r.outlet.id, { kinds: ["sale", "waste"], limit: 10 })).toEqual([]);
  });

  it("moves the cost to waste when an order is cancelled after cooking", async () => {
    const r = await kitchen();
    const o = await order(r, 5);
    await advanceItems(r.actor, o.id, "preparing");
    await cancelOrder(TZ, r.actor, o.id, "guest left");
    expect(await level(r, r.rice.id)).toEqual({ quantity: 9, value: 360 });
    expect(await report(r, r.rice.id)).toMatchObject({
      expected: { quantity: 0, value: 0 }, waste: { quantity: 1, value: 40 }, unexplained: { quantity: 0 },
    });
    await balanced(r);
  });

  it("splits a partly removed item, even when removed bit by bit", async () => {
    const r = await kitchen();
    const o = await order(r, 3);
    await advanceItems(r.actor, o.id, "preparing");
    const { items } = (await getOrderById(r.tenant.id, o.id))!;
    await voidItem(TZ, r.actor, o.id, items[0].id, 1, "burnt it");
    expect(await report(r, r.rice.id)).toMatchObject({ expected: { quantity: 0.4 }, waste: { quantity: 0.2 } });
    await voidItem(TZ, r.actor, o.id, items[0].id, 1, "burnt it");
    await voidItem(TZ, r.actor, o.id, items[0].id, 1, "burnt it");
    expect(await report(r, r.rice.id)).toMatchObject({
      expected: { quantity: 0, value: 0 }, waste: { quantity: 0.6, value: 24 }, end: { quantity: 9.4 },
    });
    await balanced(r);
  });

  it("uses the old recipe's amounts for waste after the recipe changes", async () => {
    const r = await kitchen();
    const o = await order(r, 1);
    await advanceItems(r.actor, o.id, "preparing");
    await saveRecipe(r.actor, "dish", r.dish.id, [{ materialId: r.rice.id, quantity: 900, unit: "g" }]);
    await cancelOrder(TZ, r.actor, o.id, "guest left");
    expect(await report(r, r.rice.id)).toMatchObject({ waste: { quantity: 0.2 }, end: { quantity: 9.8 } });
  });

  it("lets a dish without a recipe sell, and lists it", async () => {
    const r = await kitchen();
    const plain = await makeDish(r.tenant.id, "50.00", { name: "Water" });
    const o = await order(r, 2, plain.id);
    await advanceItems(r.actor, o.id, "ready");
    const { dishes } = await getDishCosts(r.tenant, r.outlet.id);
    expect(dishes.filter((d) => !d.hasRecipe).map((d) => [d.name, d.sold])).toEqual([["Water", 2]]);
  });

  it("adds the size's recipe and each add-on, and ignores the dish's own", async () => {
    const r = await kitchen();
    const cheese = await material(r, "Cheese");
    const group = await saveModifierGroup(r.tenant.id, null, {
      name: "Extra", minSelect: 0, maxSelect: 2, options: [{ name: "Cheese", price: 40 }, { name: "Spicy", price: 0 }],
    });
    const input = { name: "Dish", price: "100" };
    await saveMenuItem(r.tenant.id, r.dish.id, input, [{ name: "Half", price: 60 }, { name: "Full", price: 100 }], [group.id]);
    const [dish] = await getMenuItems(r.tenant.id);
    const full = dish.variants.find((v) => v.name === "Full")!;
    const [option, spicy] = dish.groups[0].options;
    await expect(saveRecipe(r.actor, "dish", dish.id, [])).rejects.toThrow("Give each size its own recipe");
    await saveRecipe(r.actor, "size", full.id, [{ materialId: r.rice.id, quantity: 300, unit: "g" }]);
    await saveRecipe(r.actor, "addon", option.id, [{ materialId: cheese.id, quantity: 50, unit: "g" }]);
    const o = await createOrder(r.tenant, {
      outletId: r.outlet.id, source: "staff", orderType: "takeaway",
      items: [{ menuItemId: dish.id, variantId: full.id, modifierIds: [option.id, spicy.id], quantity: 2 }],
    });
    await advanceItems(r.actor, o.id, "preparing");
    expect((await level(r, r.rice.id)).quantity).toBe(9.4);
    expect((await level(r, cheese.id)).quantity).toBe(-0.1);
  });

  it("keeps recipes when sizes and add-ons are renamed or swapped", async () => {
    const r = await kitchen();
    const save = (sizes: { id?: string; name: string; price: number }[]) =>
      saveMenuItem(r.tenant.id, r.dish.id, { name: "Dish", price: "100" }, sizes, []);
    await save([{ name: "Half", price: 60 }, { name: "Full", price: 100 }]);
    const [{ variants: [half, full] }] = await getMenuItems(r.tenant.id);
    await saveRecipe(r.actor, "size", half.id, [{ materialId: r.rice.id, quantity: 100, unit: "g" }]);
    await save([{ id: half.id, name: "Full", price: 60 }, { id: full.id, name: "Half", price: 100 }, { name: "Jumbo", price: 200 }]);
    const [{ variants }] = await getMenuItems(r.tenant.id);
    expect(variants.map((v) => v.name)).toEqual(["Full", "Half", "Jumbo"]);
    expect(variants[0].id).toBe(half.id);
    expect((await getRecipe(r.tenant.id, "size", half.id))!.lines).toHaveLength(1);
    // A size from another dish must not be taken over.
    const other = await makeDish(r.tenant.id);
    await saveMenuItem(r.tenant.id, other.id, { name: "Other", price: "1" }, [{ id: half.id, name: "Stolen", price: 1 }], []);
    expect((await getMenuItems(r.tenant.id)).find((d) => d.id === r.dish.id)!.variants).toHaveLength(3);
  });

  it("goes below zero when two orders take the last of a material, and flags it", async () => {
    const r = await kitchen();
    const orders = await Promise.all([order(r, 30), order(r, 30)]);
    await Promise.all(orders.map((o) => advanceItems(r.actor, o.id, "preparing")));
    expect(await level(r, r.rice.id)).toEqual({ quantity: -2, value: -80 });
    expect((await getStockAlerts(r.tenant.id, r.outlet.id)).map((a) => a.state)).toEqual(["negative"]);
    expect([...(await getShortDishes(r.tenant.id, r.outlet.id))]).toEqual([r.dish.id]);
    await buy(r, r.rice.id, 10, 50);
    expect(await level(r, r.rice.id)).toEqual({ quantity: 8, value: 400 });
    await balanced(r);
  });

  it("never blocks itself when many orders use several materials at once", async () => {
    const r = await makeRestaurant();
    const [a, b, c] = await Promise.all(["A", "B", "C"].map((n) => material(r, n)));
    const dishes = await Promise.all(
      [[a, b, c], [c, b, a], [b, c, a]].map(async (mats, i) => {
        const dish = await makeDish(r.tenant.id, "10", { name: `D${i}` });
        await saveRecipe(r.actor, "dish", dish.id, mats.map((m) => ({ materialId: m.id, quantity: 100, unit: "g" })));
        return dish;
      }),
    );
    const orders = await Promise.all(Array.from({ length: 18 }, (_, i) => order(r, 1, dishes[i % 3].id)));
    await Promise.all([
      ...orders.map((o) => advanceItems(r.actor, o.id, "preparing")),
      ...[a, b, c].map((m) => buy(r, m.id, 5, 20)),
    ]);
    for (const m of [a, b, c]) expect((await level(r, m.id)).quantity).toBe(3.2);
    await balanced(r);
  });
});

describe("the ledger", () => {
  it("refuses changes and deletes, but goes with its restaurant", async () => {
    const r = await kitchen();
    const o = await order(r, 1);
    await advanceItems(r.actor, o.id, "preparing");
    const mine = eq(stockMovements.tenantId, r.tenant.id);
    const refused = { cause: { message: expect.stringContaining("only accepts new lines") } };
    await expect(db.update(stockMovements).set({ quantity: "1" }).where(mine)).rejects.toMatchObject(refused);
    await expect(db.delete(stockMovements).where(mine)).rejects.toMatchObject(refused);
    await db.delete(tenants).where(eq(tenants.id, r.tenant.id));
    expect(await db.select().from(stockMovements).where(mine)).toEqual([]);
  });

  it("cannot record one cause twice", async () => {
    const r = await kitchen();
    const o = await order(r, 1);
    await advanceItems(r.actor, o.id, "preparing");
    await db.update(orderItems).set({ status: "queued" }).where(eq(orderItems.orderId, o.id));
    await expect(advanceItems(r.actor, o.id, "preparing")).rejects.toThrow();
    expect((await level(r, r.rice.id)).quantity).toBe(9.8);
  });

  it("notices when a balance no longer matches", async () => {
    const r = await kitchen();
    await db.update(stockBalances).set({ quantity: "1" }).where(eq(stockBalances.outletId, r.outlet.id));
    expect(await findBalanceErrors(r.outlet.id)).toHaveLength(1);
  });

  it("keeps outlets apart", async () => {
    const r = await kitchen();
    const second = await makeOutlet(r.tenant.id, "B");
    expect((await level(r, r.rice.id, second.id)).quantity).toBe(0);
    await expect(getPurchaseOrder(second.id, crypto.randomUUID())).resolves.toBeNull();
  });
});

describe("purchases", () => {
  async function ordered(price = 1000, quantity = 2) {
    const r = await makeRestaurant();
    const rice = await material(r, "Rice", "kg", [{ name: "Bag", size: 25 }]);
    const supplier = await saveSupplier(
      r.actor, null,
      { name: "Sharma Stores", contactName: null, phone: null, email: null, address: null, gstin: null, paymentDays: 7, isActive: true },
      [],
    );
    const input = { supplierId: supplier.id, lines: [{ materialId: rice.id, unit: "Bag", quantity, price }] };
    const po = await savePurchaseOrder(TZ, r.actor, null, input);
    const arrive = (bags: number, more = {}) =>
      receiveGoods(TZ, r.actor, {
        purchaseOrderId: po.id, lines: [{ materialId: rice.id, unit: "Bag", quantity: bags, price, ...more }],
      });
    const status = async () => (await getPurchaseOrder(r.outlet.id, po.id))!.order.status;
    return { ...r, rice, supplier, po, input, arrive, status };
  }

  it("goes from draft to received in parts", async () => {
    const r = await ordered();
    expect(r.po).toMatchObject({ status: "draft", total: "2000.00" });
    expect(r.po.number).toMatch(/^A-PO\/\d\d-\d\d\/0001$/);
    await expect(r.arrive(1)).rejects.toThrow("Approve the order first");
    await approvePurchaseOrder(r.actor, r.po.id);
    await expect(savePurchaseOrder(TZ, r.actor, r.po.id, r.input)).rejects.toThrow("Only a draft");
    await markPurchaseOrderSent(r.actor, r.po.id);
    await r.arrive(1, { rejectedQuantity: 1 });
    expect(await r.status()).toBe("partly_received");
    expect(await level(r, r.rice.id)).toEqual({ quantity: 25, value: 1000 });
    await r.arrive(1);
    expect(await r.status()).toBe("received");
    expect(await level(r, r.rice.id)).toEqual({ quantity: 50, value: 2000 });
    await expect(r.arrive(1)).rejects.toThrow("already closed");
    expect((await getSupplier(r.tenant.id, r.supplier.id))!.items[0].line).toMatchObject({ unit: "Bag", price: "1000.00" });
  });

  it("limits what a manager approves, and has a way to end an order", async () => {
    const r = await ordered();
    await expect(approvePurchaseOrder(r.actor, r.po.id, 1999.99)).rejects.toThrow("Ask the owner");
    await approvePurchaseOrder(r.actor, r.po.id, 2000);
    await r.arrive(1);
    await endPurchaseOrder(r.actor, r.po.id, "supplier ran out");
    expect(await r.status()).toBe("received");
    const other = await ordered();
    await endPurchaseOrder(other.actor, other.po.id, "not needed");
    expect(await other.status()).toBe("cancelled");
    await expect(approvePurchaseOrder(other.actor, other.po.id)).rejects.toThrow("not a draft");
  });

  it("counts a doubled receipt once", async () => {
    const r = await kitchen();
    const twice = () => buy(r, r.rice.id, 5, 40, { requestKey: "same-key-123" });
    const [a, b] = await Promise.all([twice(), twice()]);
    expect(a.id).toBe(b.id);
    expect((await level(r, r.rice.id)).quantity).toBe(15);
  });

  it("undoes a wrong receipt as if it never happened, even after sales at its price", async () => {
    const r = await kitchen();
    const wrong = await buy(r, r.rice.id, 10, 4000);
    await advanceItems(r.actor, (await order(r, 25)).id, "preparing");
    expect((await level(r, r.rice.id)).value).toBe(30300);
    await undoReceipt(r.actor, wrong.id, "typed 4000 for 40");
    expect(await level(r, r.rice.id)).toEqual({ quantity: 5, value: 200 });
    await expect(undoReceipt(r.actor, wrong.id, "again")).rejects.toThrow("already undone");
    await balanced(r);
    const today = businessDate(TZ);
    const spent = await getPurchaseReport(r.outlet.id, stockPeriod(TZ, today, today));
    expect(spent.byMaterial).toMatchObject([{ name: "Rice", amount: "400.00" }]);
    // The next purchase continues from the right average.
    await buy(r, r.rice.id, 5, 60);
    expect(await level(r, r.rice.id)).toEqual({ quantity: 10, value: 500 });
  });

  it("opens the purchase order again when its receipt is undone", async () => {
    const r = await ordered();
    await approvePurchaseOrder(r.actor, r.po.id);
    const receipt = await r.arrive(2);
    expect(await r.status()).toBe("received");
    await undoReceipt(r.actor, receipt.id, "wrong order");
    expect(await r.status()).toBe("approved");
    expect(await level(r, r.rice.id)).toEqual({ quantity: 0, value: 0 });
    await r.arrive(2);
    expect(await level(r, r.rice.id)).toEqual({ quantity: 50, value: 2000 });
  });

  it("does not let one restaurant touch another's records", async () => {
    const [r, x] = [await ordered(), await makeRestaurant()];
    const receipt = await buy(r, r.rice.id, 1, 1);
    await expect(approvePurchaseOrder(x.actor, r.po.id)).rejects.toThrow("not found");
    await expect(undoReceipt(x.actor, receipt.id, "steal")).rejects.toThrow("not found");
    await expect(buy(x, r.rice.id, 1, 1)).rejects.toThrow("not found");
    await expect(savePurchaseOrder(TZ, x.actor, null, r.input)).rejects.toThrow("not found");
    await expect(saveRecipe(x.actor, "dish", r.dish.id, [])).rejects.toThrow("not found");
    await expect(saveRecipe(x.actor, "dish", x.dish.id, [{ materialId: r.rice.id, quantity: 1, unit: "kg" }])).rejects.toThrow("not found");
    await expect(submitStockCount(x.actor, [{ materialId: r.rice.id, counted: 1 }])).rejects.toThrow("not found");
    await expect(setOpeningStock(x.actor, r.rice.id, 1, 1)).rejects.toThrow("not found");
    await expect(recordWaste(x.actor, { target: { menuItemId: r.dish.id }, quantity: 1, reason: "burnt" })).rejects.toThrow("not found");
    await expect(saveMaterial(x.actor, r.rice.id, { ...r.rice, name: "Mine" }, [])).rejects.toThrow("not found");
    await expect(saveSupplier(x.actor, r.supplier.id, { ...r.supplier, name: "Mine" }, [])).rejects.toThrow("not found");
  });
});

describe("waste, opening stock and counts", () => {
  it("records a whole dish as waste, once per request, and can undo it", async () => {
    const r = await kitchen();
    const waste = () =>
      recordWaste(r.actor, { target: { menuItemId: r.dish.id }, quantity: 2, reason: "burnt", requestKey: "waste-key-1" });
    await Promise.all([waste(), waste()]);
    expect(await level(r, r.rice.id)).toEqual({ quantity: 9.6, value: 384 });
    const [{ movement }] = await getMovements(r.outlet.id, { kinds: ["waste"], limit: 1 });
    await undoWaste(r.actor, movement.sourceId!);
    expect(await level(r, r.rice.id)).toEqual({ quantity: 10, value: 400 });
    await expect(undoWaste(r.actor, movement.sourceId!)).rejects.toThrow("already undone");
    await expect(
      recordWaste(r.actor, { target: { materialId: r.rice.id }, quantity: 1, unit: "Bag", reason: "burnt" }),
    ).rejects.toThrow("Choose a unit");
    await balanced(r);
  });

  it("starts opening stock once, with its cost", async () => {
    const r = await makeRestaurant();
    const oil = await material(r, "Oil", "l");
    await setOpeningStock(r.actor, oil.id, 4, 150);
    expect(await level(r, oil.id)).toEqual({ quantity: 4, value: 600 });
    await expect(setOpeningStock(r.actor, oil.id, 4, 150)).rejects.toThrow("already started");
  });

  it("keeps sales made between counting and approving", async () => {
    const r = await kitchen();
    const count = await submitStockCount(r.actor, [{ materialId: r.rice.id, counted: 9.5 }]);
    await expect(submitStockCount(r.actor, [{ materialId: r.rice.id, counted: 9 }])).rejects.toThrow("waiting");
    await advanceItems(r.actor, (await order(r, 5)).id, "preparing");
    const approvals = await Promise.allSettled([1, 2].map(() => decideStockCount(r.actor, count.id, true)));
    expect(approvals.map((a) => a.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await level(r, r.rice.id)).quantity).toBe(8.5);
  });

  it("warns when goods were written down after the count, and rejects without a change", async () => {
    const r = await kitchen();
    const count = await submitStockCount(r.actor, [{ materialId: r.rice.id, counted: 15 }]);
    expect((await getStockCount(r.outlet.id, count.id))!.lines[0].changedSince).toBe(false);
    await buy(r, r.rice.id, 5, 40);
    expect((await getStockCount(r.outlet.id, count.id))!.lines[0].changedSince).toBe(true);
    await decideStockCount(r.actor, count.id, false);
    expect((await level(r, r.rice.id)).quantity).toBe(15);
  });

  it("alerts at the outlet's minimum", async () => {
    const r = await kitchen();
    await saveStockLevels(r.actor, r.rice.id, { minStock: 9.8, reorderQuantity: 25 });
    expect(await getStockAlerts(r.tenant.id, r.outlet.id)).toEqual([]);
    await advanceItems(r.actor, (await order(r, 1)).id, "ready");
    expect(await getStockAlerts(r.tenant.id, r.outlet.id)).toMatchObject([{ name: "Rice", state: "low", reorderQuantity: 25 }]);
  });
});

describe("materials", () => {
  it("keeps the unit once it is used, and names and codes unique", async () => {
    const r = await kitchen();
    const data = { name: "Rice", code: "R1", category: null, storagePlace: null, isActive: true };
    await expect(saveMaterial(r.actor, r.rice.id, { ...data, unit: "g" }, [])).rejects.toThrow("already used in kg");
    await saveMaterial(r.actor, r.rice.id, { ...data, unit: "kg" }, [{ name: "Bag", size: 25 }]);
    expect((await getMaterial(r.tenant.id, r.rice.id))!).toMatchObject({ inUse: true, packs: [{ name: "Bag", size: "25.0000" }] });
    await expect(material(r, "rice")).rejects.toThrow("has this name");
    await expect(saveMaterial(r.actor, null, { ...data, name: "Dal", code: "r1", unit: "kg" }, [])).rejects.toThrow("used by Rice");
    await expect(material(r, "Atta", "kg", [{ name: "G", size: 5 }])).rejects.toThrow("already built in");
  });

  it("refuses recipe amounts that would round to nothing or do not fit the unit", async () => {
    const r = await kitchen();
    const recipe = (quantity: number, unit: StockUnit) =>
      saveRecipe(r.actor, "dish", r.dish.id, [{ materialId: r.rice.id, quantity, unit }]);
    await expect(recipe(0.05, "g")).rejects.toThrow("too small");
    await expect(recipe(1, "ml")).rejects.toThrow("cannot be measured in ml");
    expect((await getRecipe(r.tenant.id, "dish", r.dish.id))!.lines[0].quantity).toBe("200.000");
  });
});
