import { config } from "dotenv";
config({ path: ".env.local" });

import { mkdir, writeFile } from "fs/promises";
import path from "path";
import zlib from "zlib";
import { eq, and } from "drizzle-orm";

// Builds out the base seed (npm run db:seed) into a richer demo: more
// categories/dishes with placeholder photos, more tables in varied statuses,
// and a few sample orders at different stages — so the sample-diner tenant
// feels like a restaurant mid-service rather than an empty shell.

function solidColorPng(hex: string, size = 64): Buffer {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);

  const rowBytes = size * 3;
  const raw = Buffer.alloc((rowBytes + 1) * size);
  for (let y = 0; y < size; y++) {
    const rowStart = y * (rowBytes + 1);
    raw[rowStart] = 0; // filter type: none
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 3;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
    }
  }

  function chunk(tag: string, data: Buffer): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const tagBuf = Buffer.from(tag, "ascii");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([tagBuf, data])) >>> 0, 0);
    return Buffer.concat([len, tagBuf, data, crc]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

async function saveDemoImage(tenantId: string, hex: string): Promise<string> {
  const dir = path.join(process.cwd(), "public", "uploads", "menu", tenantId);
  await mkdir(dir, { recursive: true });
  const filename = `${crypto.randomUUID()}.png`;
  await writeFile(path.join(dir, filename), solidColorPng(hex));
  return `/uploads/menu/${tenantId}/${filename}`;
}

async function main() {
  const { db } = await import("./index");
  const { materials, memberships, menuCategories, menuItems, outlets, tables, tenants } = await import("./schema");
  const { advanceItems, createOrder } = await import("./queries/orders");
  const { issueBill, recordPayment } = await import("./queries/billing");
  const { getOpenShift, openShift } = await import("./queries/shifts");
  const { saveMenuItem, saveModifierGroup } = await import("./queries/menu");
  const { saveMaterial, saveStockLevels } = await import("./queries/materials");
  const { receiveGoods, saveSupplier } = await import("./queries/purchases");
  const { getDishCosts, saveRecipe } = await import("./queries/recipes");

  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, "sample-diner")).limit(1);
  if (!tenant) {
    console.error('No "sample-diner" tenant found — run `npm run db:seed` first.');
    process.exit(1);
  }

  const [outlet] = await db.select().from(outlets).where(eq(outlets.tenantId, tenant.id)).orderBy(outlets.createdAt).limit(1);
  const [owner] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.tenantId, tenant.id), eq(memberships.role, "owner")))
    .limit(1);
  const actor = { tenantId: tenant.id, outletId: outlet.id, userId: owner.userId };

  async function ensureCategory(name: string, sortOrder: number) {
    const [existing] = await db
      .select()
      .from(menuCategories)
      .where(and(eq(menuCategories.tenantId, tenant.id), eq(menuCategories.name, name)))
      .limit(1);
    if (existing) return existing;
    const [created] = await db.insert(menuCategories).values({ tenantId: tenant.id, name, sortOrder }).returning();
    return created;
  }

  const starters = await ensureCategory("Starters", 0);
  const mains = await ensureCategory("Mains", 1);
  const beverages = await ensureCategory("Beverages", 2);
  const desserts = await ensureCategory("Desserts", 3);

  const demoDishes = [
    { category: starters, name: "Veg Spring Rolls", description: "Crispy rolls with a sweet chilli dip", price: "180.00", isVeg: true, color: "#f4a742" },
    { category: mains, name: "Hyderabadi Biryani", description: "Slow-cooked basmati rice with spiced mutton", price: "380.00", isVeg: false, color: "#c2571b" },
    { category: beverages, name: "Masala Chai", description: "Spiced milk tea", price: "40.00", isVeg: true, color: "#8a5a2f" },
    { category: beverages, name: "Fresh Lime Soda", description: "Sweet, salted, or plain", price: "60.00", isVeg: true, color: "#c7e35a" },
    { category: beverages, name: "Mango Lassi", description: "Chilled yogurt and mango smoothie", price: "90.00", isVeg: true, color: "#f2b705" },
    { category: desserts, name: "Gulab Jamun", description: "Warm milk dumplings in sugar syrup", price: "80.00", isVeg: true, color: "#8b3a1a" },
    { category: desserts, name: "Gajar Halwa", description: "Carrot pudding with nuts and ghee", price: "110.00", isVeg: true, color: "#d9622b" },
  ];

  for (const dish of demoDishes) {
    const [existing] = await db
      .select()
      .from(menuItems)
      .where(and(eq(menuItems.tenantId, tenant.id), eq(menuItems.name, dish.name)))
      .limit(1);
    if (existing) continue;

    const imageUrl = await saveDemoImage(tenant.id, dish.color);
    await db.insert(menuItems).values({
      tenantId: tenant.id,
      categoryId: dish.category.id,
      name: dish.name,
      description: dish.description,
      price: dish.price,
      imageUrl,
      isVeg: dish.isVeg,
    });
  }

  // One dish with sizes and add-ons, to show how they work.
  const [pizza] = await db
    .select()
    .from(menuItems)
    .where(and(eq(menuItems.tenantId, tenant.id), eq(menuItems.name, "Farmhouse Pizza")))
    .limit(1);
  if (!pizza) {
    const toppings = await saveModifierGroup(tenant.id, null, {
      name: "Extra toppings",
      minSelect: 0,
      maxSelect: 3,
      options: [
        { name: "Cheese", price: 40 },
        { name: "Olives", price: 30 },
        { name: "Jalapeno", price: 25 },
      ],
    });
    await saveMenuItem(
      tenant.id,
      null,
      {
        name: "Farmhouse Pizza",
        description: "Capsicum, onion, tomato and mushroom",
        price: "199",
        categoryId: mains.id,
        isVeg: true,
        isAvailable: true,
      },
      [
        { name: "Regular", price: 199 },
        { name: "Large", price: 349 },
      ],
      [toppings.id],
    );
  }

  // Materials, one supplier, one purchase and some recipes. Before the orders, so
  // cooking them takes stock. Some dishes stay without a recipe on purpose.
  const [existingMaterial] = await db.select().from(materials).where(eq(materials.tenantId, tenant.id)).limit(1);
  if (!existingMaterial) {
    const stock = [
      { name: "Basmati rice", category: "Grains", unit: "kg", storagePlace: "Dry store", pack: { name: "Bag", size: 25 }, buy: 1, price: 2500, min: 5, order: 25 },
      { name: "Flour", category: "Grains", unit: "kg", storagePlace: "Dry store", pack: { name: "Bag", size: 10 }, buy: 1, price: 420, min: 3, order: 10 },
      { name: "Cooking oil", category: "Oils", unit: "l", storagePlace: "Dry store", pack: { name: "Can", size: 15 }, buy: 1, price: 2100, min: 5, order: 15 },
      { name: "Mutton", category: "Meat", unit: "kg", storagePlace: "Freezer", buy: 5, price: 720, min: 2, order: 5 },
      { name: "Chicken", category: "Meat", unit: "kg", storagePlace: "Freezer", buy: 6, price: 260, min: 3, order: 8 },
      { name: "Paneer", category: "Dairy", unit: "kg", storagePlace: "Fridge", buy: 3, price: 380, min: 4, order: 5 },
      { name: "Butter", category: "Dairy", unit: "kg", storagePlace: "Fridge", buy: 2, price: 540, min: 1, order: 2 },
      { name: "Milk", category: "Dairy", unit: "l", storagePlace: "Fridge", buy: 10, price: 60, min: 4, order: 10 },
      { name: "Tomato", category: "Vegetables", unit: "kg", storagePlace: "Fridge", buy: 8, price: 40, min: 3, order: 10 },
      { name: "Tea leaves", category: "Drinks", unit: "kg", storagePlace: "Dry store", buy: 1, price: 480, min: 0.25, order: 1 },
      { name: "Takeaway box", category: "Packaging", unit: "pcs", storagePlace: "Dry store", pack: { name: "Pack", size: 100 }, buy: 2, price: 450, min: 50, order: 200 },
    ] as const;
    const ids = new Map<string, string>();
    for (const m of stock) {
      const saved = await saveMaterial(
        actor,
        null,
        { name: m.name, code: null, category: m.category, unit: m.unit, storagePlace: m.storagePlace, isActive: true },
        "pack" in m ? [m.pack] : [],
      );
      ids.set(m.name, saved.id);
      await saveStockLevels(actor, saved.id, { minStock: m.min, reorderQuantity: m.order });
    }
    const lines = stock.map((m) => ({
      materialId: ids.get(m.name)!,
      unit: "pack" in m ? m.pack.name : m.unit,
      quantity: m.buy,
      price: m.price,
    }));
    const supplier = await saveSupplier(
      actor,
      null,
      {
        name: "City Wholesale",
        contactName: "Demo contact",
        phone: "9876500001",
        email: null,
        address: "Market Road, Bengaluru",
        gstin: null,
        paymentDays: 7,
        isActive: true,
      },
      lines.map(({ materialId, unit, price }) => ({ materialId, unit, price })),
    );
    await receiveGoods(tenant.timezone, actor, { supplierId: supplier.id, supplierBillNumber: "DEMO-1", note: null, lines });

    const recipes: Record<string, [string, number, "g" | "ml" | "pcs"][]> = {
      "Butter Chicken": [["Chicken", 220, "g"], ["Butter", 40, "g"], ["Tomato", 150, "g"], ["Cooking oil", 15, "ml"]],
      "Paneer Tikka": [["Paneer", 180, "g"], ["Cooking oil", 15, "ml"]],
      "Hyderabadi Biryani": [["Mutton", 180, "g"], ["Basmati rice", 150, "g"], ["Cooking oil", 25, "ml"]],
      "Veg Spring Rolls": [["Flour", 80, "g"], ["Cooking oil", 40, "ml"]],
      "Masala Chai": [["Milk", 120, "ml"], ["Tea leaves", 4, "g"]],
      "Farmhouse Pizza (Regular)": [["Flour", 150, "g"], ["Tomato", 80, "g"], ["Paneer", 60, "g"]],
      "Farmhouse Pizza (Large)": [["Flour", 260, "g"], ["Tomato", 140, "g"], ["Paneer", 110, "g"]],
    };
    const { dishes } = await getDishCosts(tenant, outlet.id);
    for (const dish of dishes) {
      const recipe = recipes[dish.name];
      if (!recipe) continue;
      await saveRecipe(
        actor,
        dish.kind,
        dish.id,
        recipe.map(([name, quantity, unit]) => ({ materialId: ids.get(name)!, quantity, unit })),
      );
    }
  }

  async function ensureTable(name: string, capacity: number, status: "available" | "occupied" | "reserved" | "cleaning") {
    const [existing] = await db
      .select()
      .from(tables)
      .where(and(eq(tables.outletId, outlet.id), eq(tables.name, name)))
      .limit(1);
    if (existing) return existing;
    const [created] = await db.insert(tables).values({ tenantId: tenant.id, outletId: outlet.id, name, capacity, status }).returning();
    return created;
  }

  const t3 = await ensureTable("T3", 6, "reserved");
  const t4 = await ensureTable("T4", 4, "cleaning");
  const patio1 = await ensureTable("Patio 1", 8, "available");
  await ensureTable("T5", 2, "available");

  const { orders: ordersTable } = await import("./schema");
  const [existingDemoOrder] = await db
    .select()
    .from(ordersTable)
    .where(and(eq(ordersTable.tenantId, tenant.id), eq(ordersTable.guestPhone, "9876500000")))
    .limit(1);

  const allItems = await db.select().from(menuItems).where(eq(menuItems.tenantId, tenant.id));
  const byName = new Map(allItems.map((i) => [i.name, i]));

  async function demoOrder(
    table: { id: string; name: string } | undefined,
    orderType: "dine_in" | "takeaway",
    itemNames: string[],
    finalStatus: "pending" | "preparing" | "ready" | "completed",
  ) {
    const order = await createOrder(tenant, {
      outletId: outlet.id,
      source: "staff",
      openedBy: owner.userId,
      guestName: "Demo Guest",
      guestPhone: "9876500000",
      orderType,
      tableId: table?.id,
      items: itemNames.map((name) => ({ menuItemId: byName.get(name)!.id, quantity: 1 })),
    });
    if (finalStatus !== "pending") await advanceItems(actor, order.id, "preparing");
    if (finalStatus === "ready" || finalStatus === "completed") await advanceItems(actor, order.id, "ready");
    if (finalStatus === "completed") {
      if (!(await getOpenShift(outlet.id))) await openShift(actor, 1000);
      const bill = await issueBill(tenant, actor, order.id);
      await recordPayment(actor, order.id, { method: "upi", amount: Number(bill.total) });
    }
    return order;
  }

  if (!existingDemoOrder) {
    await demoOrder(t3, "dine_in", ["Hyderabadi Biryani", "Masala Chai"], "preparing");
    await demoOrder(patio1, "dine_in", ["Veg Spring Rolls", "Fresh Lime Soda"], "ready");
    await demoOrder(t4, "dine_in", ["Butter Chicken", "Gulab Jamun"], "completed");
    await demoOrder(undefined, "takeaway", ["Paneer Tikka", "Mango Lassi"], "pending");
  }

  console.log("Demo seed complete.");
  console.log("Restaurant: /sample-diner");
  console.log("Owner login: owner@res-m.dev / owner1234");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
