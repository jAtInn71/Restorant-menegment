import { globSync, readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import {
  emails,
  memberships,
  plans,
  platformSettings,
  subscriptionInvoices,
  subscriptions,
  tenants,
  users,
  userTokens,
  webhookEvents,
} from "@/db/schema";
import {
  addAnnouncement,
  endAnnouncement,
  getOpenAnnouncements,
  resetUserTwoStep,
  savePlan,
  saveSettings,
  searchInvoices,
  searchUsers,
  setPlatformRole,
  setUserDisabled,
} from "@/db/queries/admin";
import { getPlatformAudit, getPlatformSettings } from "@/db/queries/platform";
import { queueEmail, sendWaitingEmails } from "@/db/queries/emails";
import { recordError, getErrors } from "@/db/queries/health";
import { acceptInvitation, createInvitation } from "@/db/queries/invitations";
import { saveOutlet } from "@/db/queries/outlets";
import { withinLimit } from "@/db/queries/rate-limit";
import {
  closeRestaurant,
  getPlatformNumbers,
  reviewRestaurant,
  searchRestaurants,
  setFree,
  setModule,
  setTrialEnd,
  suspendRestaurant,
} from "@/db/queries/restaurants";
import {
  cancelSubscription,
  choosePlan,
  getAccount,
  getOpenInvoice,
  markRefunded,
  payInvoice,
  platformToday,
  remind,
  renewIfDue,
  saveBillingDetails,
} from "@/db/queries/subscriptions";
import { closeTicket, getSupportSession, getTicket, openTicket, replyToTicket, startSupportSession } from "@/db/queries/support";
import {
  changePassword,
  checkTwoStep,
  createUser,
  enableTwoStep,
  getUser,
  hashPassword,
  resetPassword,
  sendPasswordReset,
  startTwoStep,
} from "@/db/queries/users";
import { createTenant } from "@/db/queries/tenants";
import { accountStatus, invoiceAmounts, isUpgrade, unusedCredit } from "@/lib/account";
import { handleWebhook, runBilling, startPayment } from "@/lib/collect";
import { addDays, addMonths, daysBetween } from "@/lib/day";
import { platformCan } from "@/lib/platform";
import { matchTotp, totpCode, totpStep } from "@/lib/two-step";
import { billingDetailsSchema, documentSchema, passwordSchema, platformSettingsSchema } from "@/lib/validation";
import { makeUser } from "./helpers";

// Razorpay itself, as far as our code can see it.
const razorpay = vi.hoisted(() => ({
  orders: { create: vi.fn(), fetch: vi.fn(), fetchPayments: vi.fn() },
  payments: { fetch: vi.fn(), capture: vi.fn(), createRecurringPayment: vi.fn(), refund: vi.fn() },
  customers: { create: vi.fn() },
}));
vi.mock("razorpay", () => ({ default: class { orders = razorpay.orders; payments = razorpay.payments; customers = razorpay.customers; } }));

const DAY = 86_400_000;
/** Noon in India, so a test never sits on the edge of a day. */
const noon = (day: string) => new Date(`${day}T12:00:00+05:30`);
const today = platformToday();

type PlanCode = "starter" | "growth" | "business";
const planId = async (code: PlanCode) => (await db.select().from(plans).where(eq(plans.code, code)))[0].id;

const BILLING = {
  billingName: "Asha Foods",
  billingEmail: "bills@example.test",
  billingAddress: "1 MG Road, Bengaluru",
  billingGstin: "",
  billingState: "29",
};

async function signUp(code: PlanCode = "growth", details = true) {
  const owner = await makeUser();
  const tenant = await createTenant(
    { slug: `t-${crypto.randomUUID()}`, name: `Diner ${crypto.randomUUID()}`, phone: "9876543210", state: "29", planId: await planId(code) },
    owner,
  );
  if (details) await saveBillingDetails(tenant.id, { ...BILLING, billingEmail: owner.email });
  return { tenant, owner };
}
const subOf = async (tenantId: string) => (await db.select().from(subscriptions).where(eq(subscriptions.tenantId, tenantId)))[0];
const invoiceOf = async (id: string) => (await db.select().from(subscriptionInvoices).where(eq(subscriptionInvoices.id, id)))[0];
const statusOn = async (tenantId: string, day: string) => (await getAccount(tenantId, db, noon(day))).status;
/** Leaves the billing run with one restaurant to look at. */
const billOnly = (tenantId: string) => db.update(subscriptions).set({ isFree: true }).where(ne(subscriptions.tenantId, tenantId));
const mailTo = (to: string) => db.select().from(emails).where(eq(emails.to, to)).orderBy(emails.createdAt);
const bank = { method: "bank", reference: "UTR1" } as const;

/** Buys a plan on the given day, with no trial days left over. */
async function buy(tenantId: string, code: PlanCode, interval: "monthly" | "yearly", day: string) {
  await db.update(subscriptions).set({ trialEndsOn: day }).where(eq(subscriptions.tenantId, tenantId));
  const { invoice } = await choosePlan(tenantId, await planId(code), interval, noon(day));
  return payInvoice(invoice!.id, bank, noon(day));
}

beforeAll(async () => {
  await db.update(platformSettings).set({
    legalName: "Res M Software", address: "2 Church Street, Bengaluru", gstin: "29ABCDE1234F1Z5", stateCode: "29", trialDays: 14, graceDays: 7,
  });
});
beforeEach(() => {
  vi.unstubAllEnvs();
  Object.values(razorpay).forEach((group) => Object.values(group).forEach((fn) => fn.mockReset()));
});

describe("dates", () => {
  it("keep the day of the month across short months", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-02-28", 1, 31)).toBe("2026-03-31");
    expect(addMonths("2028-02-29", 12)).toBe("2029-02-28");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(daysBetween("2026-12-24", "2027-01-01")).toBe(8);
  });
});

describe("what an account may do", () => {
  const open = { suspendedAt: null, closedAt: null };
  const sub = { isFree: false, paidUntil: null as string | null, trialEndsOn: "2026-06-15", cancelledAt: null as Date | null };
  const on = (day: string, over = {}, tenant = open) => accountStatus(tenant, { ...sub, ...over }, day, 7).status;

  it("follows from the dates, to the day", () => {
    expect(on("2026-06-14")).toBe("trial");
    expect(on("2026-06-15")).toBe("read_only");
    const paid = { paidUntil: "2026-07-15" };
    expect(on("2026-07-14", paid)).toBe("active");
    expect(on("2026-07-15", paid)).toBe("overdue");
    expect(on("2026-07-21", paid)).toBe("overdue");
    expect(on("2026-07-22", paid)).toBe("read_only");
    // Someone who cancelled gets no extra days, but keeps what is paid.
    expect(on("2026-07-14", { ...paid, cancelledAt: new Date() })).toBe("active");
    expect(on("2026-07-15", { ...paid, cancelledAt: new Date() })).toBe("read_only");
    expect(on("2030-01-01", { isFree: true })).toBe("active");
    expect(on("2026-06-14", {}, { ...open, suspendedAt: new Date() } as never)).toBe("suspended");
    expect(on("2026-06-14", {}, { suspendedAt: new Date(), closedAt: new Date() } as never)).toBe("closed");
  });

  it("is the same in lists as on the restaurant's own screens", async () => {
    const cases: [Partial<typeof subscriptions.$inferInsert>, Partial<typeof tenants.$inferInsert>][] = [
      [{ trialEndsOn: addDays(today, 1) }, {}],
      [{ trialEndsOn: today }, {}],
      [{ paidUntil: addDays(today, 1) }, {}],
      [{ paidUntil: today }, {}],
      [{ paidUntil: addDays(today, -6) }, {}],
      [{ paidUntil: addDays(today, -7) }, {}],
      [{ paidUntil: today, cancelledAt: new Date() }, {}],
      [{ isFree: true, trialEndsOn: "2020-01-01" }, {}],
      [{}, { suspendedAt: new Date() }],
      [{}, { suspendedAt: new Date(), closedAt: new Date() }],
    ];
    for (const [sub, tenant] of cases) {
      const r = await signUp("growth", false);
      if (Object.keys(sub).length) await db.update(subscriptions).set(sub).where(eq(subscriptions.tenantId, r.tenant.id));
      if (Object.keys(tenant).length) await db.update(tenants).set(tenant).where(eq(tenants.id, r.tenant.id));
      const listed = await searchRestaurants({ q: r.tenant.slug, page: 1 });
      const { status } = await getAccount(r.tenant.id);
      expect(listed.rows.map((x) => x.status)).toEqual([status]);
      expect((await searchRestaurants({ q: r.tenant.slug, status, page: 1 })).total).toBe(1);
    }
  });

  it("includes only the modules of the plan, unless switched by hand", async () => {
    const [small, admin] = [await signUp("starter"), await makeUser()];
    const modules = async () => (await getAccount(small.tenant.id)).modules;
    expect(await modules()).toEqual([]);
    await setModule(admin.id, small.tenant.id, "materials", true);
    expect(await modules()).toEqual(["materials"]);
    await setModule(admin.id, small.tenant.id, "materials", null);
    expect(await modules()).toEqual([]);
  });
});

describe("invoice amounts", () => {
  it("split GST by state, take the credit off first, and always add up", () => {
    expect(invoiceAmounts(249_900, 0, { rate: 0.18, sameState: true })).toMatchObject({ taxable: "2499.00", cgst: "224.91", sgst: "224.91", igst: "0.00", total: "2948.82" });
    expect(invoiceAmounts(249_900, 0, { rate: 0.18, sameState: false })).toMatchObject({ cgst: "0.00", igst: "449.82", total: "2948.82" });
    expect(invoiceAmounts(249_900, 50_000, null)).toMatchObject({ credit: "500.00", taxable: "1999.00", total: "1999.00", igst: "0.00" });
  });
  it("count unused days, never more than was paid", () => {
    const paid = { price: "3000.00", periodStart: "2026-06-01", periodEnd: "2026-07-01" };
    expect(unusedCredit(paid, "2026-06-16")).toBe(150_000);
    expect(unusedCredit(paid, "2026-05-20")).toBe(300_000);
    expect(unusedCredit(paid, "2026-07-05")).toBe(0);
  });
  it("know an upgrade from a downgrade", () => {
    const at = (rank: number, interval: "monthly" | "yearly") => ({ rank, interval });
    expect(isUpgrade(at(1, "monthly"), at(2, "monthly"))).toBe(true);
    expect(isUpgrade(at(1, "monthly"), at(1, "yearly"))).toBe(true);
    expect(isUpgrade(at(1, "yearly"), at(1, "monthly"))).toBe(false);
    expect(isUpgrade(at(2, "monthly"), at(1, "yearly"))).toBe(false);
  });
});

describe("buying a plan", () => {
  it("starts with a trial, needs billing details, and paying keeps the free days", async () => {
    const { tenant, owner } = await signUp("growth", false);
    const trialEnds = addDays(today, 14);
    expect(await subOf(tenant.id)).toMatchObject({ trialEndsOn: trialEnds, isFree: false });
    await expect(choosePlan(tenant.id, await planId("growth"), "monthly")).rejects.toThrow("billing details");
    await saveBillingDetails(tenant.id, { ...BILLING, billingEmail: owner.email });

    const { invoice } = await choosePlan(tenant.id, await planId("growth"), "monthly");
    expect(invoice).toMatchObject({ status: "open", number: null, taxable: "2499.00", cgst: "224.91", sgst: "224.91", total: "2948.82" });
    const paid = await payInvoice(invoice!.id, bank);
    expect(paid).toMatchObject({ status: "paid", periodStart: trialEnds, periodEnd: addMonths(trialEnds, 1) });
    expect(paid.number).toMatch(/^SUB\/\d\d-\d\d\/\d{5}$/);
    expect(paid.number!.length).toBeLessThanOrEqual(16);
    expect(await subOf(tenant.id)).toMatchObject({ paidUntil: addMonths(trialEnds, 1) });
    expect(await statusOn(tenant.id, today)).toBe("active");
    expect((await mailTo(owner.email)).at(-1)?.subject).toContain(paid.number!);
    await expect(payInvoice(invoice!.id, bank)).rejects.toThrow("already paid");
  });

  it("charges IGST to another state, and no GST at all without our own GSTIN", async () => {
    const { tenant, owner } = await signUp();
    await saveBillingDetails(tenant.id, { ...BILLING, billingEmail: owner.email, billingState: "27", billingGstin: "27ABCDE1234F1Z5" });
    const { invoice } = await choosePlan(tenant.id, await planId("starter"), "monthly");
    expect(invoice).toMatchObject({ cgst: "0.00", igst: "179.82", total: "1178.82", buyer: { gstin: "27ABCDE1234F1Z5" } });
    // Correcting the details corrects the unpaid invoice too.
    await saveBillingDetails(tenant.id, { ...BILLING, billingEmail: owner.email });
    expect(await getOpenInvoice(tenant.id)).toMatchObject({ cgst: "89.91", igst: "0.00", buyer: { stateCode: "29" } });
    expect((await invoiceOf(invoice!.id)).status).toBe("void");
  });

  it("becomes read-only by itself when nobody pays, and opens again on payment", async () => {
    const { tenant } = await signUp();
    await buy(tenant.id, "growth", "monthly", "2026-01-31");
    expect(await subOf(tenant.id)).toMatchObject({ paidUntil: "2026-02-28", anchorDay: 31 });
    expect(await statusOn(tenant.id, "2026-02-27")).toBe("active");
    expect(await statusOn(tenant.id, "2026-02-28")).toBe("overdue");
    expect(await statusOn(tenant.id, "2026-03-07")).toBe("read_only");

    expect(await renewIfDue(tenant.id, noon("2026-02-24"))).toBeNull();
    const renewal = await renewIfDue(tenant.id, noon("2026-02-25"));
    expect(renewal).toMatchObject({ kind: "renewal", dueOn: "2026-02-28" });
    expect(await renewIfDue(tenant.id, noon("2026-02-26"))).toBeNull();
    // Paid late but in time: the used days count, and it goes back to the 31st.
    await payInvoice(renewal!.id, bank, noon("2026-03-05"));
    expect(await subOf(tenant.id)).toMatchObject({ paidUntil: "2026-03-31" });

    // Paid long after it became read-only: the closed days are not charged.
    const late = await renewIfDue(tenant.id, noon("2026-04-20"));
    await payInvoice(late!.id, bank, noon("2026-04-20"));
    expect(await subOf(tenant.id)).toMatchObject({ paidUntil: "2026-05-20", anchorDay: 20 });
    expect(await statusOn(tenant.id, "2026-04-20")).toBe("active");
  });

  it("upgrades at once for the difference, also twice, without giving money away", async () => {
    const { tenant } = await signUp("starter");
    await buy(tenant.id, "starter", "monthly", "2026-06-01");
    const { invoice: up } = await choosePlan(tenant.id, await planId("growth"), "monthly", noon("2026-06-16"));
    // 15 of 30 days of ₹999 are left.
    expect(up).toMatchObject({ kind: "upgrade", price: "2499.00", credit: "499.50", taxable: "1999.50" });
    expect(await subOf(tenant.id)).toMatchObject({ planId: await planId("starter") });
    await payInvoice(up!.id, bank, noon("2026-06-16"));
    expect(await subOf(tenant.id)).toMatchObject({ planId: await planId("growth"), paidUntil: "2026-07-16" });

    // Ten days later to yearly: 20 of 30 days of ₹2,499, and nothing of the first plan again.
    const { invoice: year } = await choosePlan(tenant.id, await planId("growth"), "yearly", noon("2026-06-26"));
    expect(year).toMatchObject({ credit: "1666.00", taxable: "23324.00" });
    await payInvoice(year!.id, bank, noon("2026-06-26"));
    expect(await subOf(tenant.id)).toMatchObject({ interval: "yearly", paidUntil: "2027-06-26" });
  });

  it("moves to a smaller plan only after the paid days, and only if everything fits", async () => {
    const { tenant, owner } = await signUp();
    await buy(tenant.id, "growth", "monthly", "2026-06-01");
    const starter = await planId("starter");
    const branch = { name: "Branch", address: null, phone: null, gstin: null, fssaiNumber: null, billPrefix: "BR", isActive: true, acceptingOrders: true };
    const second = await saveOutlet({ tenantId: tenant.id, userId: owner.id }, null, branch);
    await expect(choosePlan(tenant.id, starter, "monthly", noon("2026-06-10"))).rejects.toThrow("Close some first");
    await saveOutlet({ tenantId: tenant.id, userId: owner.id }, second.id, { ...branch, isActive: false });

    expect(await choosePlan(tenant.id, starter, "monthly", noon("2026-06-10"))).toEqual({ startsOn: "2026-07-01" });
    expect(await subOf(tenant.id)).toMatchObject({ planId: await planId("growth"), nextPlanId: starter });
    const renewal = await renewIfDue(tenant.id, noon("2026-06-29"));
    expect(renewal).toMatchObject({ planName: "Starter", taxable: "999.00" });
    await payInvoice(renewal!.id, bank, noon("2026-06-29"));
    expect(await subOf(tenant.id)).toMatchObject({ planId: starter, nextPlanId: null, paidUntil: "2026-08-01" });
  });

  it("can be cancelled and taken back, and a refund ends the days it paid for", async () => {
    const { tenant, owner } = await signUp();
    const paid = await buy(tenant.id, "growth", "monthly", today);
    await cancelSubscription(tenant.id);
    expect(await renewIfDue(tenant.id, noon(addMonths(today, 1)))).toBeNull();
    expect(await choosePlan(tenant.id, await planId("growth"), "monthly")).toEqual({ startsOn: paid.periodEnd });
    expect((await subOf(tenant.id)).cancelledAt).toBeNull();
    await expect(choosePlan(tenant.id, await planId("growth"), "monthly")).rejects.toThrow("already have");

    await markRefunded(paid.id, "Changed their mind", owner.id);
    expect(await invoiceOf(paid.id)).toMatchObject({ status: "refunded", creditNoteNumber: expect.stringMatching(/^SUBC\/\d\d-\d\d\/\d{4}$/) });
    expect(await statusOn(tenant.id, today)).toBe("read_only");
    await expect(markRefunded(paid.id, "Again", owner.id)).rejects.toThrow("Only a paid");
  });

  it("gives invoices numbers without gaps when many are paid at once, and pays each only once", async () => {
    const shops = await Promise.all(Array.from({ length: 5 }, () => signUp()));
    const growth = await planId("growth");
    const open = await Promise.all(shops.map(async (s) => (await choosePlan(s.tenant.id, growth, "monthly")).invoice!));
    const results = await Promise.allSettled(open.flatMap((i) => [payInvoice(i.id, bank), payInvoice(i.id, bank)]));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    const all = await db.select().from(subscriptionInvoices).where(inArray(subscriptionInvoices.status, ["paid", "refunded"]));
    const numbers = all.filter((i) => i.number!.includes(invoiceYear(all, open[0].id))).map((i) => Number(i.number!.slice(-5))).sort((a, b) => a - b);
    expect(numbers).toEqual(numbers.map((_, i) => i + 1));
    for (const s of shops) expect((await subOf(s.tenant.id)).paidUntil).toBe(addMonths(addDays(today, 14), 1));
  });
  const invoiceYear = (all: { id: string; number: string | null }[], id: string) => all.find((i) => i.id === id)!.number!.slice(0, 9);

  it("never charges a free account and refuses hidden or unpriced plans", async () => {
    const [{ tenant }, admin] = [await signUp(), await makeUser()];
    await expect(choosePlan(tenant.id, await planId("business"), "monthly")).rejects.toThrow("agreed together");
    await setFree(admin.id, tenant.id, true);
    await expect(choosePlan(tenant.id, await planId("growth"), "monthly")).rejects.toThrow("free of charge");
    expect(await statusOn(tenant.id, "2035-01-01")).toBe("active");
    await setFree(admin.id, tenant.id, false);
    expect(await subOf(tenant.id)).toMatchObject({ isFree: false, trialEndsOn: addDays(today, 14) });
  });
});

describe("plan limits", () => {
  const branch = (n: number) => ({ name: `B${n}`, address: null, phone: null, gstin: null, fssaiNumber: null, billPrefix: `B${"ABCDEF"[n]}`, isActive: true, acceptingOrders: true });

  it("stop one outlet too many, even when two are added at the same moment", async () => {
    const { tenant, owner } = await signUp("growth");
    const actor = { tenantId: tenant.id, userId: owner.id };
    // Warm connections first, or opening them would put the calls in a row.
    await Promise.all(Array.from({ length: 6 }, () => db.execute("SELECT pg_sleep(0.05)")));
    const all = await Promise.allSettled([0, 1, 2, 3, 4, 5].map((n) => saveOutlet(actor, null, branch(n))));
    expect(all.filter((r) => r.status === "fulfilled")).toHaveLength(2);
  });

  it("stop one person too many, even when all are invited at the same moment", async () => {
    const { tenant, owner } = await signUp("starter");
    await Promise.all(Array.from({ length: 10 }, () => db.execute("SELECT pg_sleep(0.05)")));
    const invited = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        createInvitation({ tenantId: tenant.id, userId: owner.id }, { email: `c${i}-${tenant.id}@example.test`, role: "owner", outletIds: [] }),
      ),
    );
    expect(invited.filter((r) => r.status === "fulfilled")).toHaveLength(7);
  });

  it("count invited people, and check again when they join", async () => {
    const { tenant, owner } = await signUp("starter");
    const actor = { tenantId: tenant.id, userId: owner.id };
    const invite = async (email: string) => createInvitation(actor, { email, role: "owner", outletIds: [] });
    const guest = await makeUser();
    const token = await invite(guest.email);
    for (let i = 0; i < 6; i++) await invite(`p${i}-${tenant.id}@example.test`);
    await expect(invite("one-more@example.test")).rejects.toThrow("8 people");
    for (let i = 0; i < 7; i++) await db.insert(memberships).values({ tenantId: tenant.id, userId: (await makeUser()).id, role: "owner" });
    await expect(acceptInvitation(token, guest.id)).rejects.toThrow("8 people");
  });
});

describe("the billing run", () => {
  it("reminds once per event", async () => {
    const { tenant, owner } = await signUp();
    const end = (await subOf(tenant.id)).trialEndsOn;
    const subjects = async () => (await mailTo(owner.email)).map((m) => m.subject);
    await remind(tenant.id, noon(addDays(end, -4)));
    expect(await subjects()).toEqual([]);
    await remind(tenant.id, noon(addDays(end, -3)));
    await remind(tenant.id, noon(addDays(end, -1)));
    await remind(tenant.id, noon(end));
    await remind(tenant.id, noon(addDays(end, 1)));
    expect((await subjects()).map((s) => s.replace(tenant.name, "X"))).toEqual([expect.stringContaining("trial ends"), "X is now read-only"]);
  });

  it("announces an automatic payment, charges on the due day, and never twice", async () => {
    vi.stubEnv("RAZORPAY_KEY_ID", "key");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "secret");
    const { tenant } = await signUp();
    await billOnly(tenant.id);
    await buy(tenant.id, "growth", "monthly", today);
    const due = (await subOf(tenant.id)).paidUntil!;
    await db.update(subscriptions).set({ autopayCustomer: "cust_1", autopayToken: "token_1" }).where(eq(subscriptions.tenantId, tenant.id));
    razorpay.orders.fetchPayments.mockResolvedValue({ items: [] });
    razorpay.orders.create.mockResolvedValue({ id: `order_${tenant.id}` });
    const mine = () => razorpay.orders.create.mock.calls.filter(([o]) => o.notes.tenant_id === tenant.id);
    const charges = () => razorpay.payments.createRecurringPayment.mock.calls.filter(([o]) => o.notes.tenant_id === tenant.id);

    await runBilling(noon(addDays(due, -3)));
    await runBilling(noon(addDays(due, -2)));
    expect(mine()).toHaveLength(1);
    expect(mine()[0][0]).toMatchObject({
      amount: 294_882,
      notification: { token_id: "token_1", payment_after: new Date(`${due}T10:00:00+05:30`).getTime() / 1000 },
    });
    expect(charges()).toHaveLength(0);

    // The answer gets lost: it must look again before charging anew.
    razorpay.payments.createRecurringPayment.mockRejectedValueOnce(new Error("timeout"));
    await expect(runBilling(noon(due))).rejects.toThrow("timeout");
    await runBilling(new Date(noon(due).getTime() + 3_600_000));
    expect(charges()).toHaveLength(1);
    const invoice = (await getOpenInvoice(tenant.id))!;
    razorpay.orders.fetchPayments.mockImplementation(async (id: string) => ({ items: id === invoice.providerOrderId ? [{ id: `pay_${tenant.id}`, status: "captured" }] : [] }));
    razorpay.payments.fetch.mockResolvedValue({ id: `pay_${tenant.id}`, status: "captured", amount: 294_882, currency: "INR", order_id: invoice.providerOrderId });
    razorpay.orders.fetch.mockResolvedValue({ notes: { invoice_id: invoice.id } });
    await runBilling(new Date(noon(due).getTime() + 1.1 * DAY));
    expect(charges()).toHaveLength(1);
    expect(await invoiceOf(invoice.id)).toMatchObject({ status: "paid", method: "razorpay" });
  });

  it("starts again after the bank said no, up to three times", async () => {
    vi.stubEnv("RAZORPAY_KEY_ID", "key");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "secret");
    const { tenant, owner } = await signUp();
    await billOnly(tenant.id);
    await buy(tenant.id, "growth", "monthly", today);
    const due = (await subOf(tenant.id)).paidUntil!;
    await db.update(subscriptions).set({ autopayCustomer: "cust_1", autopayToken: "token_2" }).where(eq(subscriptions.tenantId, tenant.id));
    let n = 0;
    razorpay.orders.fetchPayments.mockResolvedValue({ items: [] });
    razorpay.orders.create.mockImplementation(async () => ({ id: `order_${tenant.id}_${++n}` }));
    razorpay.payments.createRecurringPayment.mockRejectedValue({ statusCode: 400, error: { description: "Card expired" } });
    for (let hour = -72; hour < 14 * 24; hour += 8) await runBilling(new Date(noon(due).getTime() + hour * 3_600_000)).catch(() => {});
    const charges = razorpay.payments.createRecurringPayment.mock.calls.filter(([o]) => o.notes.tenant_id === tenant.id);
    expect(charges).toHaveLength(3);
    expect(new Set(charges.map(([o]) => o.order_id)).size).toBe(3);
    expect(await getOpenInvoice(tenant.id)).toMatchObject({ lastError: "Card expired", attempts: 3 });
    expect((await mailTo(owner.email)).filter((m) => m.subject.includes("did not work"))).toHaveLength(3);
  });
});

describe("payments from Razorpay", () => {
  async function openInvoice() {
    vi.stubEnv("RAZORPAY_KEY_ID", "key");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "secret");
    const { tenant } = await signUp();
    const invoice = (await choosePlan(tenant.id, await planId("growth"), "monthly")).invoice!;
    const paymentId = `pay_${invoice.id}`;
    razorpay.orders.create.mockResolvedValue({ id: `order_${invoice.id}` });
    razorpay.orders.fetch.mockResolvedValue({ notes: { invoice_id: invoice.id } });
    const payment = { id: paymentId, status: "captured", amount: 294_882, currency: "INR", order_id: `order_${invoice.id}` };
    razorpay.payments.fetch.mockResolvedValue(payment);
    const event = (type = "payment.captured") => ({ event: type, payload: { payment: { entity: { id: paymentId } } } });
    return { tenant, invoice, payment, event };
  }
  const known = async (id: string) => (await db.select().from(webhookEvents).where(eq(webhookEvents.eventId, id)))[0];

  it("count once, however often and in whatever order they are reported", async () => {
    const { tenant, invoice, event } = await openInvoice();
    const ids = [1, 2, 3].map((n) => `evt_${invoice.id}_${n}`);
    await Promise.all(ids.map((id, i) => handleWebhook(id, event(i ? "payment.captured" : "order.paid"))));
    await handleWebhook(ids[0], event());
    expect(await invoiceOf(invoice.id)).toMatchObject({ status: "paid" });
    expect((await subOf(tenant.id)).paidUntil).toBe(addMonths(addDays(today, 14), 1));
    for (const id of ids) expect((await known(id)).handledAt).not.toBeNull();
  });

  it("are refused when the amount is wrong or the invoice is gone, and stay visible", async () => {
    const { invoice, payment, event } = await openInvoice();
    razorpay.payments.fetch.mockResolvedValue({ ...payment, amount: 100 });
    await handleWebhook(`evt_low_${invoice.id}`, event());
    expect(await invoiceOf(invoice.id)).toMatchObject({ status: "open" });
    expect(await known(`evt_low_${invoice.id}`)).toMatchObject({ handledAt: null, lastError: expect.stringContaining("not the amount") });

    razorpay.payments.fetch.mockResolvedValue(payment);
    await payInvoice(invoice.id, bank);
    await handleWebhook(`evt_twice_${invoice.id}`, event());
    expect((await known(`evt_twice_${invoice.id}`)).lastError).toContain("Refund it");
  });

  it("are tried again when Razorpay does not answer, and ignored when they are not ours", async () => {
    const { invoice, event } = await openInvoice();
    razorpay.payments.fetch.mockRejectedValueOnce(new Error("down"));
    await expect(handleWebhook(`evt_${invoice.id}`, event())).rejects.toThrow("down");
    await handleWebhook(`evt_${invoice.id}`, event());
    expect((await invoiceOf(invoice.id)).status).toBe("paid");
    razorpay.orders.fetch.mockResolvedValue({ notes: {} });
    await handleWebhook(`evt_other_${invoice.id}`, event());
    expect((await known(`evt_other_${invoice.id}`)).handledAt).not.toBeNull();
  });

  it("use one order for two tabs, and ask for permission only when wanted", async () => {
    const { tenant, invoice } = await openInvoice();
    await startPayment(invoice, { autopay: false, contact: "9876543210" });
    await startPayment(await invoiceOf(invoice.id), { autopay: false, contact: "9876543210" });
    expect(razorpay.orders.create).toHaveBeenCalledTimes(1);
    expect(razorpay.orders.create.mock.calls[0][0].token).toBeUndefined();
    razorpay.customers.create.mockResolvedValue({ id: "cust_9" });
    razorpay.orders.create.mockResolvedValue({ id: `order2_${invoice.id}` });
    expect(await startPayment(await invoiceOf(invoice.id), { autopay: true, contact: "9876543210" })).toMatchObject({ customer: "cust_9" });
    expect(razorpay.orders.create.mock.calls[1][0]).toMatchObject({ customer_id: "cust_9", token: { max_amount: 589_764 } });
    expect((await subOf(tenant.id)).autopayToken).toBeNull();
  });
});

describe("logging in", () => {
  const person = async () => {
    const email = `${crypto.randomUUID()}@example.test`;
    return { ...(await createUser({ email, passwordHash: await hashPassword("old password here") })), email };
  };
  const linkIn = (body: string) => /\/(?:reset-password|verify-email)\/(\S+)/.exec(body)![1];

  it("knows the published two-step codes and uses each once", async () => {
    // RFC 6238, appendix B: the ASCII secret "12345678901234567890".
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect(totpCode(secret, totpStep(59_000))).toBe("287082");
    expect(totpCode(secret, totpStep(1_111_111_109_000))).toBe("081804");
    expect(matchTotp(secret, "287082", 0, 89_000)).toBe(1);
    expect(matchTotp(secret, "287082", 1, 59_000)).toBeNull();
    expect(matchTotp(secret, "287082", 0, 150_000)).toBeNull();
  });

  it("asks for the second step only once it is proven to work", async () => {
    const user = await person();
    const { secret } = await startTwoStep(user.id);
    expect((await startTwoStep(user.id)).secret).toBe(secret);
    expect((await getUser(user.id))?.totpSecret).not.toContain(secret);
    await expect(enableTwoStep(user.id, "000000")).rejects.toThrow("not right");
    const codes = await enableTwoStep(user.id, totpCode(secret, totpStep()));
    // The code used for switching it on is spent; the next one works, once.
    expect(await checkTwoStep(user.id, totpCode(secret, totpStep()))).toBe(false);
    const next = totpCode(secret, totpStep() + 1);
    expect(await checkTwoStep(user.id, next)).toBe(true);
    expect(await checkTwoStep(user.id, next)).toBe(false);
    expect(await checkTwoStep(user.id, codes[0].toUpperCase())).toBe(true);
    expect(await checkTwoStep(user.id, codes[0])).toBe(false);
  });

  it("resets a password by a link that works once, and ends every login", async () => {
    const user = await person();
    await sendPasswordReset(user.email.toUpperCase());
    await sendPasswordReset(user.email);
    const mails = await mailTo(user.email);
    const [older, newest] = mails.map((m) => linkIn(m.body));
    await expect(resetPassword(older, "x")).rejects.toThrow("too old");
    expect(await db.select().from(userTokens).where(eq(userTokens.tokenHash, newest))).toEqual([]);
    const both = await Promise.allSettled([resetPassword(newest, "hash-a"), resetPassword(newest, "hash-b")]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const after = await getUser(user.id);
    expect(after).toMatchObject({ sessionVersion: 2 });
    expect(after?.emailVerified).not.toBeNull();

    await sendPasswordReset(user.email);
    await db.update(userTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(userTokens.userId, user.id));
    await expect(resetPassword(linkIn((await mailTo(user.email)).at(-1)!.body), "x")).rejects.toThrow("too old");
    // Asking for an unknown address does nothing and says nothing.
    await expect(sendPasswordReset("nobody@example.test")).resolves.toBeUndefined();
  });

  it("changes a password only with the old one", async () => {
    const user = await person();
    await expect(changePassword(user.id, "wrong", "a brand new one")).rejects.toThrow("not right");
    await changePassword(user.id, "old password here", "a brand new one");
    expect((await getUser(user.id))?.sessionVersion).toBe(2);
  });

  it("limits tries, also when they come all at once", async () => {
    const key = `test:${crypto.randomUUID()}`;
    const tries = await Promise.all(Array.from({ length: 12 }, () => withinLimit(key, 5, 15)));
    expect(tries.filter(Boolean)).toHaveLength(5);
  });

  it("wants passwords that are hard to guess", () => {
    for (const bad of ["short", "aaaaaaaaaaaa", "password123", "1234567890", "x".repeat(73)]) expect(passwordSchema.safeParse(bad).success).toBe(false);
    expect(passwordSchema.safeParse("green table seven").success).toBe(true);
  });
});

describe("platform staff", () => {
  it("each do only their own work", () => {
    expect(platformCan("support", "support")).toBe(true);
    expect(platformCan("support", "billing")).toBe(false);
    expect(platformCan("finance", "manage")).toBe(false);
    expect(platformCan("sales", "billing")).toBe(false);
    expect(platformCan(null, "view")).toBe(false);
  });

  it("approve, refuse, suspend and close with a reason, and nothing is deleted", async () => {
    const [{ tenant }, admin] = [await signUp(), await makeUser()];
    const now = async () => (await getAccount(tenant.id)).status;
    await expect(reviewRestaurant(admin.id, tenant.id, false, "")).rejects.toThrow("reason");
    await reviewRestaurant(admin.id, tenant.id, false, "GST paper is unreadable");
    expect(await now()).toBe("suspended");
    await reviewRestaurant(admin.id, tenant.id, true, "");
    expect(await now()).toBe("trial");
    await suspendRestaurant(admin.id, tenant.id, "Fake orders");
    // Approving papers must not lift a suspension made for another reason.
    await reviewRestaurant(admin.id, tenant.id, true, "");
    expect(await now()).toBe("suspended");
    await closeRestaurant(admin.id, tenant.id, "Asked to leave");
    expect(await now()).toBe("closed");
    expect(await db.select().from(tenants).where(eq(tenants.id, tenant.id))).toHaveLength(1);
  });

  it("can lengthen a trial but not a paid plan", async () => {
    const [{ tenant }, admin] = [await signUp(), await makeUser()];
    await setTrialEnd(admin.id, tenant.id, addDays(today, 40), "Opening later");
    expect((await subOf(tenant.id)).trialEndsOn).toBe(addDays(today, 40));
    await buy(tenant.id, "growth", "monthly", today);
    await expect(setTrialEnd(admin.id, tenant.id, addDays(today, 60), "More")).rejects.toThrow("not on a trial");
  });

  it("see into a restaurant only for a while", async () => {
    const [{ tenant }, helper] = [await signUp(), await makeUser()];
    expect(await getSupportSession(helper.id, tenant.id)).toBeNull();
    await startSupportSession(helper.id, tenant.id, "Bill does not print");
    expect(await getSupportSession(helper.id, tenant.id)).not.toBeNull();
    expect(await getSupportSession(helper.id, (await signUp()).tenant.id)).toBeNull();
    const { rows } = await db.execute(`SELECT summary FROM audit_logs WHERE tenant_id = '${tenant.id}'`);
    expect(rows).toEqual([{ summary: expect.stringContaining("Bill does not print") }]);
    await db.execute(`UPDATE support_sessions SET expires_at = now() WHERE tenant_id = '${tenant.id}'`);
    expect(await getSupportSession(helper.id, tenant.id)).toBeNull();
  });

  it("answer questions, which stay with the restaurant that asked", async () => {
    const [mine, other, helper] = [await signUp(), await signUp(), await makeUser()];
    const ticket = await openTicket(mine.tenant.id, mine.owner.id, { subject: "Printer", priority: "urgent", body: "It is stuck" });
    expect(await getTicket(ticket.id, other.tenant.id)).toBeNull();
    await expect(replyToTicket(ticket.id, { userId: other.owner.id, tenantId: other.tenant.id }, "Mine!")).rejects.toThrow("not found");
    await replyToTicket(ticket.id, { userId: helper.id }, "Switch it off and on");
    expect((await getTicket(ticket.id, mine.tenant.id))?.ticket.status).toBe("waiting_them");
    expect((await mailTo(mine.owner.email)).at(-1)?.body).toContain("Switch it off and on");
    await closeTicket(ticket.id, other.tenant.id);
    expect((await getTicket(ticket.id))?.ticket.status).toBe("waiting_them");
  });

  it("get dashboard numbers that match the invoices", async () => {
    const before = await getPlatformNumbers();
    const [monthly, yearly] = [await signUp(), await signUp()];
    await buy(monthly.tenant.id, "starter", "monthly", today);
    await buy(yearly.tenant.id, "growth", "yearly", today);
    const after = await getPlatformNumbers();
    const mine = (n: typeof after) => n.rows.filter((r) => [monthly.tenant.id, yearly.tenant.id].includes(r.tenant.id));
    expect(mine(before)).toHaveLength(0);
    expect(mine(after).map((r) => r.status)).toEqual(["active", "active"]);
    expect(Number(after.monthlyIncome)).toBeGreaterThanOrEqual(999 + 2082.5);
  });
});

describe("the admin screens", () => {
  it("find people with their restaurants, and take % as a letter", async () => {
    const { tenant, owner } = await signUp();
    const { rows, total } = await searchUsers({ q: owner.email.toUpperCase(), page: 1 });
    expect(total).toBe(1);
    expect(rows[0]).toMatchObject({ twoStep: false, restaurants: [{ id: tenant.id, name: tenant.name, role: "owner" }] });
    expect((await searchUsers({ q: "%", page: 1 })).total).toBe(0);
  });

  it("switch people off at once, but never yourself", async () => {
    const [admin, person] = [await makeUser(), await makeUser()];
    const version = (await getUser(person.id))!.sessionVersion;
    await setUserDisabled(admin.id, person.id, true);
    expect(await getUser(person.id)).toMatchObject({ disabledAt: expect.any(Date), sessionVersion: version + 1 });
    await expect(setPlatformRole(admin.id, person.id, "support")).rejects.toThrow();
    await setUserDisabled(admin.id, person.id, false);
    for (const self of [setUserDisabled(admin.id, admin.id, true), setPlatformRole(admin.id, admin.id, null), resetUserTwoStep(admin.id, admin.id)]) {
      await expect(self).rejects.toThrow("your own account");
    }
    await db.update(users).set({ emailVerified: null }).where(eq(users.id, person.id));
    await expect(setPlatformRole(admin.id, person.id, "support")).rejects.toThrow("confirm their email");
    await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, person.id));
    await setPlatformRole(admin.id, person.id, "support");
    expect((await searchUsers({ q: person.email, staffOnly: true, page: 1 })).total).toBe(1);
  });

  it("write down the old and the new value of a price, and nothing when nothing changed", async () => {
    const admin = await makeUser();
    const name = `Plan ${crypto.randomUUID().slice(0, 8)}`;
    const data = { name, description: "", monthlyPrice: 500, yearlyPrice: null, maxOutlets: 1, maxStaff: null, maxOrders: null, modules: [], rank: 5, isPublic: false };
    await savePlan(admin.id, null, data);
    await expect(savePlan(admin.id, null, data)).rejects.toThrow("already a plan");
    const [plan] = await db.select().from(plans).where(eq(plans.name, name));
    await savePlan(admin.id, plan.id, data);
    await savePlan(admin.id, plan.id, { ...data, monthlyPrice: 649.5 });
    const mine = (await getPlatformAudit({ limit: 500 })).filter((r) => r.log.userId === admin.id);
    expect(mine.map((r) => r.log.action)).toEqual(["plan.update", "plan.create"]);
    expect(mine[0].log).toMatchObject({ before: { monthlyPrice: "500.00" }, after: { monthlyPrice: "649.50" } });

    const settings: Parameters<typeof saveSettings>[1] = await getPlatformSettings();
    await saveSettings(admin.id, { ...settings, graceDays: 9 });
    expect((await getPlatformSettings()).graceDays).toBe(9);
    await saveSettings(admin.id, settings);
  });

  it("list invoices by status and announcements while they last", async () => {
    const [{ tenant }, admin] = [await signUp(), await makeUser()];
    await buy(tenant.id, "growth", "monthly", today);
    const paid = await searchInvoices({ status: "paid", page: 1 });
    expect(paid.rows.every((r) => r.invoice.status === "paid")).toBe(true);
    expect(paid.rows.some((r) => r.tenantName === tenant.name)).toBe(true);
    await addAnnouncement(admin.id, `Work tonight ${admin.id}`, 1);
    const mine = async () => (await getOpenAnnouncements()).filter((a) => a.message.includes(admin.id));
    const [news] = await mine();
    await endAnnouncement(admin.id, news.id);
    expect(await mine()).toEqual([]);
  });

  it("are all guarded", () => {
    const files = globSync("src/app/admin/**/*.{ts,tsx}");
    const open = files.filter((f) => /page\.tsx$/.test(f) && !readFileSync(f, "utf8").includes("await requirePlatform("));
    expect(files.length).toBeGreaterThan(12);
    expect(open).toEqual([]);
    for (const f of files.filter((f) => readFileSync(f, "utf8").startsWith('"use server";'))) {
      const actions = readFileSync(f, "utf8").split(/^export /m).slice(1);
      const loose = actions.filter((a) => !/\bchange(With)?\(\s*"(manage|billing|sell|support)"/.test(a)).map((a) => a.split("\n")[0]);
      expect(loose.every((l) => l.includes("leaveSupportView"))).toBe(true);
    }
  });
});

describe("mail", () => {
  const send = (over = {}) => queueEmail(db, { to: `${crypto.randomUUID()}@example.test`, subject: "Hi", body: "secret link", ...over });

  it("goes out once, forgets its text, and is tried again when the mail company is down", async () => {
    vi.stubEnv("EMAIL_API_KEY", "k");
    vi.stubEnv("EMAIL_FROM", "Res M <hello@example.test>");
    await db.update(emails).set({ status: "sent" });
    const once = crypto.randomUUID();
    await send({ onceKey: once });
    await send({ onceKey: once });
    const [mail] = await db.select().from(emails).where(eq(emails.onceKey, once));
    const requests = vi.fn();
    vi.stubGlobal("fetch", async (_url: string, init: { headers: Record<string, string>; body: string }) => {
      requests(init);
      return requests.mock.calls.length === 1 ? new Response("busy", { status: 503 }) : new Response("{}");
    });
    try {
      await sendWaitingEmails();
      const read = async () => (await db.select().from(emails).where(eq(emails.id, mail.id)))[0];
      expect(await read()).toMatchObject({ status: "waiting", attempts: 1, lastError: expect.stringContaining("503") });
      await sendWaitingEmails();
      expect(requests).toHaveBeenCalledTimes(1);
      await db.update(emails).set({ sendAfter: new Date(0) }).where(eq(emails.id, mail.id));
      await Promise.all([sendWaitingEmails(), sendWaitingEmails()]);
      expect(requests).toHaveBeenCalledTimes(2);
      expect(await read()).toMatchObject({ status: "sent", body: "" });
      expect(requests.mock.calls[1][0].headers["Idempotency-Key"]).toBe(mail.id);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("error log", () => {
  it("counts equal errors on one line", async () => {
    const route = `render /${crypto.randomUUID()}`;
    await recordError({ message: "Order 12 not found", route });
    await recordError({ message: "Order 99 not found", route });
    expect((await getErrors()).filter((e) => e.route === route)).toMatchObject([{ hits: 2 }]);
  });
});

describe("forms", () => {
  it("check GSTINs against states and papers against their pattern", () => {
    expect(billingDetailsSchema.safeParse({ ...BILLING, billingGstin: "27ABCDE1234F1Z5" }).success).toBe(false);
    expect(billingDetailsSchema.safeParse({ ...BILLING, billingGstin: "29ABCDE1234F1Z5" }).success).toBe(true);
    expect(documentSchema.safeParse({ kind: "pan", number: "abcde1234f", expiresOn: "" }).data?.number).toBe("ABCDE1234F");
    expect(documentSchema.safeParse({ kind: "fssai", number: "1".repeat(14), expiresOn: "" }).success).toBe(false);
    const settings = { productName: "X", legalName: "", address: "", gstin: "29ABCDE1234F1Z5", stateCode: "29", sacCode: "998314", gstPercent: "18", invoicePrefix: "SUB", supportEmail: "", supportPhone: "", bankDetails: "", trialDays: "14", graceDays: "7" };
    expect(platformSettingsSchema.safeParse(settings).success).toBe(false);
    expect(platformSettingsSchema.safeParse({ ...settings, legalName: "Y", address: "Z" }).success).toBe(true);
  });
});

describe("the read-only rule", () => {
  it("guards every action in the restaurant's screens", () => {
    // Pages may use requirePermission. An action that used it would skip the
    // check for unpaid accounts and for our own support view.
    const files = globSync("src/app/**/*.{ts,tsx}").filter((f) => f.includes("[tenantSlug]"));
    const actions = files.filter((f) => readFileSync(f, "utf8").startsWith('"use server";'));
    expect(actions.length).toBeGreaterThan(5);
    const loose = actions.flatMap((f) =>
      readFileSync(f, "utf8").split("\n").filter((line) => line.includes("requirePermission(")).map((line) => `${f}: ${line.trim()}`),
    );
    expect(loose).toEqual([expect.stringContaining("requirePermission(slug, null)")]);
  });
});

