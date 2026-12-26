import { describe, expect, it } from "vitest";
import {
  cancelTransfer, getBatches, getPrepared, getTransfer, makeBatch, receiveTransfer, saveBatchRecipe, sendTransfer, undoBatch,
} from "@/db/queries/central-kitchen";
import { getMaterial, saveMaterial } from "@/db/queries/materials";
import { receiveGoods, undoReceipt } from "@/db/queries/purchases";
import { findBalanceErrors, getStock, getStockReport, setOpeningStock, stockPeriod } from "@/db/queries/stock";
import { businessDate } from "@/db/tx";
import { makeOutlet, makeRestaurant } from "./helpers";

const TZ = "Asia/Kolkata";

/** Tomato at ₹50 and oil at ₹200; 4 kg of gravy takes 5 kg tomato and 500 g oil. */
async function setup() {
  const r = await makeRestaurant();
  const branch = await makeOutlet(r.tenant.id, "Branch");
  const add = (name: string) => saveMaterial(r.actor, null, { name, code: null, category: null, unit: "kg", storagePlace: null, isActive: true }, []);
  const [tomato, oil, gravy] = [await add("Tomato"), await add("Oil"), await add("Gravy")];
  const buy = (materialId: string, quantity: number, price: number) =>
    receiveGoods(TZ, r.actor, { lines: [{ materialId, unit: "kg", quantity, price }] });
  const receipt = await buy(tomato.id, 20, 50);
  await buy(oil.id, 2, 200);
  const recipe = { batchSize: 4, lines: [{ materialId: tomato.id, quantity: 5, unit: "kg" as const }, { materialId: oil.id, quantity: 500, unit: "g" as const }] };
  await saveBatchRecipe(r.actor, gravy.id, recipe);
  const level = async (materialId: string, outletId = r.outlet.id) => {
    const [row] = await getStock(r.tenant.id, outletId, { materialId });
    return [row.quantity, Number(row.value.toFixed(2))];
  };
  const branchActor = { ...r.actor, outletId: branch.id };
  const balanced = async () => expect([await findBalanceErrors(r.outlet.id), await findBalanceErrors(branch.id)]).toEqual([[], []]);
  const send = (materialId: string, quantity: number, more = {}) =>
    sendTransfer(TZ, r.actor, { toOutletId: branch.id, lines: [{ materialId, unit: "kg", quantity }], note: null, ...more });
  return { ...r, branch, branchActor, tomato, oil, gravy, recipe, receipt, level, balanced, send };
}

describe("kitchen batches", () => {
  it("takes the materials and puts their whole cost into what was made", async () => {
    const r = await setup();
    const batch = await makeBatch(r.actor, { materialId: r.gravy.id, quantity: 6, requestKey: "batch-key-1" });
    await makeBatch(r.actor, { materialId: r.gravy.id, quantity: 6, requestKey: "batch-key-1" });
    expect(Number(batch.cost)).toBe(525);
    expect(await r.level(r.gravy.id)).toEqual([6, 525]);
    expect(await r.level(r.tomato.id)).toEqual([12.5, 625]);
    expect(await r.level(r.oil.id)).toEqual([1.25, 250]);
    expect(await getBatches(r.outlet.id, 5)).toHaveLength(1);
    await r.balanced();
  });

  it("can be undone while nothing was used, and only once", async () => {
    const r = await setup();
    const batch = await makeBatch(r.actor, { materialId: r.gravy.id, quantity: 4 });
    await undoBatch(r.actor, batch.id);
    expect([await r.level(r.gravy.id), await r.level(r.tomato.id), await r.level(r.oil.id)]).toEqual([[0, 0], [20, 1000], [2, 400]]);
    await expect(undoBatch(r.actor, batch.id)).rejects.toThrow("already undone");
    const second = await makeBatch(r.actor, { materialId: r.gravy.id, quantity: 4 });
    await r.send(r.gravy.id, 1);
    await expect(undoBatch(r.actor, second.id)).rejects.toThrow("already used");
    await r.balanced();
  });

  it("does not block when many are made at once", async () => {
    const r = await setup();
    await saveBatchRecipe(r.actor, r.oil.id, { batchSize: 1, lines: [{ materialId: r.gravy.id, quantity: 1, unit: "kg" }] });
    await Promise.all([1, 2, 3, 4].flatMap(() => [makeBatch(r.actor, { materialId: r.gravy.id, quantity: 1 }), makeBatch(r.actor, { materialId: r.oil.id, quantity: 1 })]));
    await r.balanced();
  });

  it("checks the recipe and says what is short", async () => {
    const r = await setup();
    const line = r.recipe.lines[0];
    await expect(saveBatchRecipe(r.actor, r.gravy.id, { batchSize: 1, lines: [{ ...line, materialId: r.gravy.id }] })).rejects.toThrow("from itself");
    await expect(saveBatchRecipe(r.actor, r.gravy.id, { batchSize: 1, lines: [{ ...line, unit: "ml" }] })).rejects.toThrow("cannot be measured");
    await expect(makeBatch(r.actor, { materialId: r.tomato.id, quantity: 1 })).rejects.toThrow("no batch recipe");
    expect((await getPrepared(r.tenant.id, r.outlet.id))[0].short).toEqual([]);
    expect((await getPrepared(r.tenant.id, r.branch.id))[0].short).toEqual(["Tomato", "Oil"]);
    expect((await getMaterial(r.tenant.id, r.gravy.id))!.inUse).toBe(true);
    await saveBatchRecipe(r.actor, r.gravy.id, null);
    expect(await getPrepared(r.tenant.id, r.outlet.id)).toEqual([]);
  });

  it("keeps working when a receipt from before is undone", async () => {
    const r = await setup();
    await makeBatch(r.actor, { materialId: r.gravy.id, quantity: 4 });
    await undoReceipt(r.actor, r.receipt.id, "typed twice");
    expect((await r.level(r.tomato.id))[0]).toBe(-5);
    await r.balanced();
  });
});

describe("transfers between outlets", () => {
  it("moves quantity and value, and books what is missing as waste", async () => {
    const r = await setup();
    const t = await r.send(r.tomato.id, 10, { requestKey: "send-key-1" });
    expect((await r.send(r.tomato.id, 10, { requestKey: "send-key-1" })).id).toBe(t.id);
    expect(t.number).toMatch(/-ST\/.*\/0001$/);
    expect(await r.level(r.tomato.id)).toEqual([10, 500]);
    expect(await r.level(r.tomato.id, r.branch.id)).toEqual([0, 0]);
    await expect(receiveTransfer(r.branchActor, t.id, [{ materialId: r.tomato.id, quantity: 11 }])).rejects.toThrow("Only 10");
    await expect(receiveTransfer(r.actor, t.id, [{ materialId: r.tomato.id, quantity: 9 }])).rejects.toThrow("not found");
    await receiveTransfer(r.branchActor, t.id, [{ materialId: r.tomato.id, quantity: 9 }]);
    expect(await r.level(r.tomato.id, r.branch.id)).toEqual([9, 450]);
    await expect(receiveTransfer(r.branchActor, t.id, [{ materialId: r.tomato.id, quantity: 9 }])).rejects.toThrow("already received");
    await expect(cancelTransfer(r.actor, t.id)).rejects.toThrow("already received");
    const today = businessDate(TZ);
    const [row] = await getStockReport(r.branch.id, stockPeriod(TZ, today, today));
    expect(row).toMatchObject({ moved: { quantity: 10, value: 500 }, waste: { quantity: 1, value: 50 }, end: { quantity: 9, value: 450 } });
    await expect(setOpeningStock(r.branchActor, r.tomato.id, 5, 1)).rejects.toThrow("already started");
    await r.balanced();
  });

  it("gives everything back when cancelled", async () => {
    const r = await setup();
    const t = await r.send(r.tomato.id, 20);
    await expect(cancelTransfer(r.branchActor, t.id)).rejects.toThrow("not found");
    await cancelTransfer(r.actor, t.id);
    expect(await r.level(r.tomato.id)).toEqual([20, 1000]);
    await r.balanced();
  });

  it("is received or cancelled, never both", async () => {
    const r = await setup();
    const t = await r.send(r.tomato.id, 5);
    const results = await Promise.allSettled([cancelTransfer(r.actor, t.id), receiveTransfer(r.branchActor, t.id, [{ materialId: r.tomato.id, quantity: 5 }])]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect((await r.level(r.tomato.id))[0] + (await r.level(r.tomato.id, r.branch.id))[0]).toBe(20);
    await r.balanced();
  });

  it("stays inside one restaurant", async () => {
    const [r, other] = [await setup(), await setup()];
    await expect(r.send(r.tomato.id, 1, { toOutletId: other.outlet.id })).rejects.toThrow("another outlet");
    await expect(r.send(r.tomato.id, 1, { toOutletId: r.outlet.id })).rejects.toThrow("another outlet");
    await expect(r.send(other.tomato.id, 1)).rejects.toThrow("not found");
    const t = await r.send(r.tomato.id, 1);
    expect(await getTransfer(other.outlet.id, t.id)).toBeNull();
    await expect(receiveTransfer(other.branchActor, t.id, [])).rejects.toThrow("not found");
  });
});
