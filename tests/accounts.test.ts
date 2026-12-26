import { getMenuItemById, setMenuItemPhoto } from "@/db/queries/menu";
import { describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { memberships, type tenants } from "@/db/schema";
import { acceptInvitation, createInvitation, deleteInvitation, findInvitation } from "@/db/queries/invitations";
import { getMembersForTenant, LastOwnerError, removeMembership, setStaffAccess } from "@/db/queries/memberships";
import { getStaffOutlets, saveOutlet } from "@/db/queries/outlets";
import { createOrder } from "@/db/queries/orders";
import { can, isStaffRole, STAFF_ROLES, staffHome, type StaffRole } from "@/lib/permissions";
import { createTenant, getTenantById, updateTenantSettings } from "@/db/queries/tenants";
import { getPlans } from "@/db/queries/subscriptions";
import { createUser, findUserByEmail } from "@/db/queries/users";
import { loginSchema, signupSchema, tenantSchema, tenantSettingsSchema } from "@/lib/validation";
import { makeDish, makeOutlet, makeRestaurant, makeTenant, makeUser } from "./helpers";

type Tenant = typeof tenants.$inferSelect;
const setRole = (tenant: Tenant, userId: string, role: StaffRole, outletIds: string[] = []) =>
  db.transaction((tx) => setStaffAccess(tx, tenant.id, userId, { role, outletIds }));
const remove = (tenant: Tenant, userId: string) => db.transaction((tx) => removeMembership(tx, tenant.id, userId));

describe("restaurant owners", () => {
  it("keeps the last owner", async () => {
    const tenant = await makeTenant();
    const outlet = await makeOutlet(tenant.id);
    const [owner, manager] = [await makeUser(), await makeUser()];
    await setRole(tenant, owner.id, "owner");
    await setRole(tenant, manager.id, "manager", [outlet.id]);
    await expect(remove(tenant, owner.id)).rejects.toThrow(LastOwnerError);
    await expect(setRole(tenant, owner.id, "manager", [outlet.id])).rejects.toThrow(LastOwnerError);
    await remove(tenant, manager.id);
    expect((await getMembersForTenant(tenant.id)).map((m) => m.user.id)).toEqual([owner.id]);
  });

  it("keeps one owner when two remove each other at the same moment", async () => {
    const tenant = await makeTenant();
    const [a, b] = [await makeUser(), await makeUser()];
    await setRole(tenant, a.id, "owner");
    await setRole(tenant, b.id, "owner");

    // Holding both rows forces the two removals to overlap: each gets as far as
    // it can (past its owner check, if nothing stops it) before either finishes.
    let removals: Promise<PromiseSettledResult<void>[]> | undefined;
    await db.transaction(async (tx) => {
      await tx.select().from(memberships).where(eq(memberships.tenantId, tenant.id)).for("update");
      removals = Promise.allSettled([remove(tenant, a.id), remove(tenant, b.id)]);
      await vi.waitFor(async () => {
        const { rows } = await db.execute(sql`
          SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`);
        expect(rows).toHaveLength(2);
      });
    });
    const results = await removals!;
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await getMembersForTenant(tenant.id)).toHaveLength(1);
  });
});

describe("staff access", () => {
  it("limits staff to their own outlets, while owners reach all active ones", async () => {
    const { tenant, outlet, user } = await makeRestaurant();
    const [second, foreign] = [await makeOutlet(tenant.id, "B"), (await makeRestaurant()).outlet];
    const reach = async (role: StaffRole) => (await getStaffOutlets(tenant.id, user.id, role)).map((o) => o.id);
    expect(await reach("owner")).toEqual([outlet.id, second.id]);
    await setRole(tenant, user.id, "cashier", [second.id, foreign.id]);
    expect(await reach("cashier")).toEqual([second.id]);
    await expect(setRole(tenant, user.id, "waiter", [foreign.id])).rejects.toThrow("at least one outlet");
    await db.delete(memberships).where(eq(memberships.userId, user.id));
    expect(await reach("cashier")).toEqual([]);
  });

  it("gives each role only its own work", () => {
    const allowed = (permission: Parameters<typeof can>[1]) => STAFF_ROLES.filter((role) => can(role, permission));
    expect(allowed("administer")).toEqual(["owner"]);
    expect(allowed("adjust")).toEqual(["owner", "manager"]);
    expect(allowed("takePayment")).toEqual(["owner", "manager", "cashier"]);
    expect(allowed("cook")).toEqual(["owner", "manager", "kitchen"]);
    for (const outsider of ["customer", null, undefined, "toString"]) {
      expect(can(outsider, "takeOrders")).toBe(false);
      expect(isStaffRole(outsider)).toBe(false);
    }
    expect(staffHome("x", "kitchen")).toBe("/x/staff/kitchen");
  });
});

describe("invitations", () => {
  async function invite(role: StaffRole = "cashier") {
    const r = await makeRestaurant();
    const guest = await makeUser();
    const token = await createInvitation({ tenantId: r.tenant.id, userId: r.user.id }, { email: guest.email, role, outletIds: [r.outlet.id] });
    return { ...r, guest, token };
  }
  const membersOf = async (tenant: Tenant) => (await getMembersForTenant(tenant.id)).map((m) => [m.user.id, m.membership.role, m.outletIds]);

  it("add exactly the invited person, once", async () => {
    const { tenant, outlet, guest, token } = await invite();
    await expect(acceptInvitation(token, (await makeUser()).id)).rejects.toThrow("different email");
    await expect(acceptInvitation("wrong-token", guest.id)).rejects.toThrow("no longer valid");
    await acceptInvitation(token, guest.id);
    expect(await membersOf(tenant)).toEqual([[guest.id, "cashier", [outlet.id]]]);
    await expect(acceptInvitation(token, guest.id)).rejects.toThrow("no longer valid");
    await expect(createInvitation({ tenantId: tenant.id, userId: guest.id }, { email: guest.email, role: "owner", outletIds: [] })).rejects.toThrow("already on the team");
  });

  it("stop working when replaced, removed or expired", async () => {
    const { tenant, user, guest, token } = await invite();
    const again = await createInvitation({ tenantId: tenant.id, userId: user.id }, { email: guest.email, role: "waiter", outletIds: [] });
    expect(await findInvitation(token)).toBeNull();
    const { invitation } = (await findInvitation(again))!;
    await db.execute(sql`UPDATE invitations SET expires_at = now() - interval '1 second' WHERE id = ${invitation.id}`);
    expect(await findInvitation(again)).toBeNull();
    await expect(acceptInvitation(again, guest.id)).rejects.toThrow("no longer valid");
    await deleteInvitation(tenant.id, invitation.id);
    expect(await membersOf(tenant)).toEqual([]);
  });
});

describe("outlets", () => {
  const data = { name: "Branch", address: null, phone: null, gstin: null, fssaiNumber: null, billPrefix: "BR", isActive: true, acceptingOrders: true };

  it("come with every new restaurant", async () => {
    const user = await makeUser();
    const tenant = await createTenant(
      { slug: `t-${crypto.randomUUID()}`, name: "New", phone: "9876543210", state: "29", planId: (await getPlans(true))[0].id },
      user,
    );
    expect(await getStaffOutlets(tenant.id, user.id, "owner")).toMatchObject([{ name: "Main outlet", phone: "9876543210" }]);
    expect((await getMembersForTenant(tenant.id))[0].membership.role).toBe("owner");
  });

  it("need their own bill letters, and cannot close while busy or when last", async () => {
    const r = await makeRestaurant();
    const actor = { tenantId: r.tenant.id, userId: r.user.id };
    await expect(saveOutlet(actor, null, { ...data, billPrefix: "A" })).rejects.toThrow("bill letters");
    await expect(saveOutlet(actor, r.outlet.id, { ...data, isActive: false })).rejects.toThrow("At least one");
    const branch = await saveOutlet(actor, null, data);
    await createOrder(r.tenant, { outletId: branch.id, source: "staff", orderType: "takeaway", items: [{ menuItemId: r.dish.id, quantity: 1 }] });
    await expect(saveOutlet(actor, branch.id, { ...data, isActive: false })).rejects.toThrow("open orders");
    expect(await saveOutlet(actor, r.outlet.id, { ...data, name: "Old", billPrefix: "A", isActive: false })).toMatchObject({ isActive: false });
    await expect(saveOutlet({ ...actor, tenantId: (await makeRestaurant()).tenant.id }, branch.id, data)).rejects.toThrow("not found");
  });
});

describe("emails", () => {
  it("are lowercased at signup and login", () => {
    const input = { displayName: "A", email: "  Asha@Example.COM ", password: "plenty long words" };
    expect(signupSchema.parse(input).email).toBe("asha@example.com");
    expect(loginSchema.parse(input).email).toBe("asha@example.com");
  });

  it("find the same account in any letter case, and the database refuses a second one", async () => {
    const id = crypto.randomUUID();
    const user = await createUser({ email: `Asha.${id}@Example.test`, passwordHash: "x" });
    expect((await findUserByEmail(`ASHA.${id}@example.TEST`))?.id).toBe(user.id);
    await expect(
      db.execute(sql`INSERT INTO users (email) VALUES (${`ASHA.${id}@example.test`})`),
    ).rejects.toThrow();
  });
});

describe("restaurant web names", () => {
  const rest = { name: "X", phone: "9876543210", state: "29", planId: crypto.randomUUID() };
  it.each(["admin", "login", "invite", "API", " signup "])("rejects %s", (slug) => {
    expect(tenantSchema.safeParse({ ...rest, slug }).success).toBe(false);
  });
  it("accepts a normal name", () => {
    expect(tenantSchema.safeParse({ ...rest, slug: "admin-cafe" }).success).toBe(true);
  });
});

describe("restaurant settings", () => {
  const valid = { name: "Cafe", address: "", phone: "", brandColor: "#112233", taxPercent: "5", timezone: "Asia/Kolkata", legalName: "", billFooter: "", cashierDiscountLimit: "10", managerPurchaseLimit: "5000", pricesIncludeTax: false, roundOff: true };

  it.each([
    { taxPercent: "-1" }, { taxPercent: "101" }, { taxPercent: "" }, { taxPercent: "5.555" },
    { timezone: "Mars/Base" }, { timezone: "+05:30" }, { phone: "123" }, { name: " " }, { brandColor: "red" },
  ])("rejects %j", (change) => {
    expect(tenantSettingsSchema.safeParse({ ...valid, ...change }).success).toBe(false);
  });

  it("are saved, and an optional field can be cleared", async () => {
    expect(tenantSettingsSchema.safeParse(valid).success).toBe(true);
    const tenant = await makeTenant({ address: "Old address" });
    await updateTenantSettings(tenant.id, {
      name: "Cafe", address: null, phone: "9876543210", brandColor: "#112233", taxRate: "0.1250", timezone: "Asia/Dubai",
      legalName: null, billFooter: null, cashierDiscountLimit: 5, managerPurchaseLimit: "5000.00", pricesIncludeTax: true, roundOff: true,
    }, (await makeUser()).id);
    expect(await getTenantById(tenant.id)).toMatchObject({
      name: "Cafe", address: null, phone: "9876543210", taxRate: "0.1250", timezone: "Asia/Dubai",
      legalName: null, billFooter: null, cashierDiscountLimit: 5, managerPurchaseLimit: "5000.00", pricesIncludeTax: true, roundOff: true,
    });
  });
});

describe("dish photos", () => {
  it("change only for a dish of the same restaurant, and give back the old photo", async () => {
    const [mine, other] = [await makeTenant(), await makeTenant()];
    const dish = await makeDish(mine.id, "100.00", { imageUrl: "/uploads/menu/old.jpg" });
    const photo = async () => (await getMenuItemById(mine.id, dish.id))?.imageUrl;

    await expect(setMenuItemPhoto(other.id, dish.id, "/uploads/menu/theirs.jpg")).rejects.toThrow("not found");
    expect(await photo()).toBe("/uploads/menu/old.jpg");
    expect(await setMenuItemPhoto(mine.id, dish.id, "/uploads/menu/new.jpg")).toBe("/uploads/menu/old.jpg");
    expect(await photo()).toBe("/uploads/menu/new.jpg");
  });
});
