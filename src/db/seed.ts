import { config } from "dotenv";
config({ path: ".env.local" });

import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";

async function main() {
  // The passwords below are public, in the source code.
  if (process.env.NODE_ENV === "production") throw new Error("Sample data is only for your own computer");
  // Dynamic imports: static imports are hoisted and evaluated before the
  // dotenv.config() call above, which would construct the pg Pool with an
  // empty DATABASE_URL — these must load after env vars are in place.
  const { db } = await import("./index");
  const { users, tenants, memberships, menuCategories, menuItems, outlets, plans, subscriptions } = await import("./schema");

  const adminEmail = "admin@res-m.dev";
  const adminPassword = "admin1234";
  const ownerEmail = "owner@res-m.dev";
  const ownerPassword = "owner1234";

  await db
    .insert(users)
    .values({
      email: adminEmail,
      passwordHash: await bcrypt.hash(adminPassword, 10),
      name: "Platform Admin",
      platformRole: "admin",
      emailVerified: new Date(),
    })
    .onConflictDoNothing({ target: users.email });

  await db
    .insert(users)
    .values({
      email: ownerEmail,
      passwordHash: await bcrypt.hash(ownerPassword, 10),
      name: "Sample Owner",
      emailVerified: new Date(),
    })
    .onConflictDoNothing({ target: users.email });

  const [tenant] = await db
    .insert(tenants)
    .values({
      slug: "sample-diner",
      name: "Sample Diner",
      address: "123 MG Road, Bengaluru",
      phone: "9876543210",
      brandColor: "#e11d48",
      approval: "approved",
    })
    .onConflictDoNothing({ target: tenants.slug })
    .returning();

  const [ownerRow] = await db.select().from(users).where(eq(users.email, ownerEmail)).limit(1);
  const [tenantRow] = tenant
    ? [tenant]
    : await db.select().from(tenants).where(eq(tenants.slug, "sample-diner")).limit(1);

  if (tenant) {
    await db.insert(outlets).values({
      tenantId: tenant.id,
      name: "Main outlet",
      address: tenant.address,
      phone: tenant.phone,
      billPrefix: "A",
    });
    const [plan] = await db.select().from(plans).where(eq(plans.code, "business"));
    await db.insert(subscriptions).values({ tenantId: tenant.id, planId: plan.id, trialEndsOn: "2026-01-01", isFree: true });
  }

  if (ownerRow && tenantRow) {
    await db
      .insert(memberships)
      .values({ userId: ownerRow.id, tenantId: tenantRow.id, role: "owner" })
      .onConflictDoNothing();
  }

  // Only seed sample menu content the first time this tenant is created.
  if (tenant && tenantRow) {
    const [starters] = await db
      .insert(menuCategories)
      .values({ tenantId: tenantRow.id, name: "Starters", sortOrder: 0 })
      .returning();
    const [mains] = await db
      .insert(menuCategories)
      .values({ tenantId: tenantRow.id, name: "Mains", sortOrder: 1 })
      .returning();

    await db.insert(menuItems).values([
      {
        tenantId: tenantRow.id,
        categoryId: starters.id,
        name: "Paneer Tikka",
        description: "Grilled cottage cheese skewers",
        price: "220.00",
        isVeg: true,
      },
      {
        tenantId: tenantRow.id,
        categoryId: starters.id,
        name: "Chicken 65",
        description: "Spicy fried chicken bites",
        price: "260.00",
        isVeg: false,
      },
      {
        tenantId: tenantRow.id,
        categoryId: mains.id,
        name: "Butter Chicken",
        description: "Creamy tomato curry",
        price: "340.00",
        isVeg: false,
      },
      {
        tenantId: tenantRow.id,
        categoryId: mains.id,
        name: "Dal Makhani",
        description: "Slow-cooked black lentils",
        price: "260.00",
        isVeg: true,
      },
    ]);
  }

  console.log("Seed complete.");
  console.log(`Admin login: ${adminEmail} / ${adminPassword}`);
  console.log(`Owner login: ${ownerEmail} / ${ownerPassword} — restaurant: /sample-diner`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
