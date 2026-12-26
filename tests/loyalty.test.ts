import { describe, expect, it } from "vitest";
import { db } from "@/db";
import { issueBill, recordPayment, refundPayment, getPaymentsForOrder, voidBill } from "@/db/queries/billing";
import { adjustPoints, getLoyalGuests, getPoints, usablePoints } from "@/db/queries/loyalty";
import { applyPoints, cancelOrder, createOrder, setDiscount, setGuest, voidItem, getOrderById } from "@/db/queries/orders";
import { makeRestaurant, openTestShift } from "./helpers";

const PHONE = "9876543210";
async function setup(values = {}) {
  const r = await makeRestaurant({ loyaltyEarn: 10, loyaltyPointValue: "1.00", ...values });
  await openTestShift(r.actor);
  const order = (quantity = 2, guestPhone: string | undefined = PHONE) =>
    createOrder(r.tenant, {
      outletId: r.outlet.id, source: "staff", openedBy: r.user.id, orderType: "takeaway", guestPhone, items: [{ menuItemId: r.dish.id, quantity }],
    });
  const pay = async (orderId: string) => {
    const bill = await issueBill(r.tenant, r.actor, orderId);
    return recordPayment(r.actor, orderId, { method: "cash", amount: Number(bill.total) });
  };
  return { ...r, order, pay, points: (phone = PHONE) => getPoints(db, r.tenant.id, phone), give: (n: number) => adjustPoints(r.actor, PHONE, n, "a gift") };
}

describe("earning points", () => {
  it("gives them once, when the bill is fully paid", async () => {
    const r = await setup();
    const { id } = await r.order(); // ₹210 with tax
    const bill = await issueBill(r.tenant, r.actor, id);
    await recordPayment(r.actor, id, { method: "cash", amount: 100 });
    expect(await r.points()).toBe(0);
    await recordPayment(r.actor, id, { method: "upi", amount: Number(bill.total) - 100 });
    expect(await r.points()).toBe(21);
  });

  it("takes them back in step with refunds", async () => {
    const r = await setup();
    const { id } = await r.order();
    await r.pay(id);
    const [{ payment }] = await getPaymentsForOrder(id);
    await refundPayment(r.tenant, r.actor, id, payment.id, { method: "cash", amount: 100, reason: "cold food" });
    expect(await r.points()).toBe(11);
    await refundPayment(r.tenant, r.actor, id, payment.id, { method: "cash", amount: 110, reason: "cold food" });
    expect(await r.points()).toBe(0);
  });

  it("needs a phone number and a running programme", async () => {
    const r = await setup();
    const guestless = await createOrder(r.tenant, { outletId: r.outlet.id, source: "staff", orderType: "takeaway", items: [{ menuItemId: r.dish.id, quantity: 1 }] });
    await r.pay(guestless.id);
    const off = await setup({ loyaltyEarn: 0 });
    await off.pay((await off.order()).id);
    expect([await r.points(), await off.points()]).toEqual([0, 0]);
  });

  it("moves with the guest when the number was wrong, and stays apart per restaurant", async () => {
    const [r, other] = [await setup(), await setup()];
    const { id } = await r.order(2, "9000000000");
    await setGuest(r.actor, id, { name: "Asha", phone: PHONE });
    await r.pay(id);
    expect([await r.points("9000000000"), await r.points(), await other.points()]).toEqual([0, 21, 0]);
    expect(await getLoyalGuests(r.tenant.id, { limit: 5 })).toMatchObject([{ phone: PHONE, name: "Asha", points: 21, orders: 1 }]);
  });
});

describe("using points", () => {
  it("lowers the price before tax and takes the points", async () => {
    const r = await setup();
    await r.give(150);
    const { id } = await r.order();
    expect(await applyPoints(r.actor, id, 100)).toMatchObject({ discount: "100.00", tax: "5.00", total: "105.00" });
    expect(await r.points()).toBe(50);
    await r.pay(id);
    expect(await r.points()).toBe(60);
  });

  it("refuses more than the guest has, than the order needs, or than is allowed", async () => {
    const r = await setup({ loyaltyMinPoints: 20 });
    await r.give(500);
    const { id } = await r.order();
    await expect(applyPoints(r.actor, id, 501)).rejects.toThrow("has 500 points");
    await expect(applyPoints(r.actor, id, 201)).rejects.toThrow("at most 200");
    await expect(applyPoints(r.actor, id, 19)).rejects.toThrow("At least 20");
    await expect(applyPoints(r.actor, id, 50, "9000000000")).rejects.toThrow("Log in with the phone number");
    expect(usablePoints({ loyaltyEarn: 1, loyaltyPointValue: "1", loyaltyMinPoints: 20 }, 500, "200.00")).toBe(200);
    expect(await r.points()).toBe(500);
  });

  it("gives them back when removed, replaced by a discount, or the order is cancelled", async () => {
    const r = await setup();
    await r.give(100);
    const { id } = await r.order();
    await applyPoints(r.actor, id, 80);
    await applyPoints(r.actor, id, 100);
    expect(await r.points()).toBe(0);
    await applyPoints(r.actor, id, 0);
    expect(await r.points()).toBe(100);
    await applyPoints(r.actor, id, 60);
    await setDiscount(r.actor, id, { type: "percent", value: 5, reason: "regular" });
    expect(await r.points()).toBe(100);
    await expect(applyPoints(r.actor, id, 10)).rejects.toThrow("already has a discount");
    await setDiscount(r.actor, id, null);
    await applyPoints(r.actor, id, 60);
    await cancelOrder("Asia/Kolkata", r.actor, id, "guest left");
    expect(await r.points()).toBe(100);
  });

  it("only takes what is needed after a dish was removed", async () => {
    const r = await setup();
    await r.give(150);
    const { id } = await r.order();
    await applyPoints(r.actor, id, 150);
    const { items } = (await getOrderById(r.tenant.id, id))!;
    await voidItem("Asia/Kolkata", r.actor, id, items[0].id, 1, "not wanted");
    expect(await r.points()).toBe(50);
  });

  it("cannot change under a finished bill, and a voided bill keeps the points on the order", async () => {
    const r = await setup();
    await r.give(100);
    const { id } = await r.order();
    await applyPoints(r.actor, id, 50);
    await issueBill(r.tenant, r.actor, id);
    await expect(applyPoints(r.actor, id, 0)).rejects.toThrow("bill is already made");
    await expect(setGuest(r.actor, id, { name: null, phone: null })).rejects.toThrow("bill is already made");
    await voidBill(r.tenant, r.actor, id, "wrong name");
    expect(await r.points()).toBe(50);
  });

  it("never spends the same points twice at once", async () => {
    const r = await setup();
    await r.give(100);
    const both = [await r.order(), await r.order()];
    const results = await Promise.allSettled(both.map((o) => applyPoints(r.actor, o.id, 100)));
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await r.points()).toBe(0);
  });
});
