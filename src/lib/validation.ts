import { z } from "zod";
import { MAX_ITEM_QUANTITY } from "@/lib/cart-limits";
import { isDay } from "@/lib/day";
import { ATTENDANCE_STATUSES, PAY_TYPES } from "@/lib/payroll";
import { reachesAllOutlets, STAFF_ROLES } from "@/lib/permissions";
import { DOCUMENT_KINDS, MODULES, PLATFORM_ROLES } from "@/lib/platform";
import { STATES } from "@/lib/states";
import { CHOOSABLE_REASONS, lineAmount, STOCK_UNITS } from "@/lib/stock";
import { SUPPLIER_PAYMENT_METHODS, SUPPLIER_ROLES } from "@/lib/supplier";

// Rules ported from the old src/utils/validationUtils.js, expressed as zod schemas.

export const emailSchema = z.string().trim().toLowerCase().email("Please enter a valid email");
const EASY_PASSWORDS = /^(.)\1+$|^(0?1234567890?|password|qwerty|admin|welcome|iloveyou|restaurant)[\d!@#.]*$/i;
export const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters. A few words together work well")
  // bcrypt ignores everything after 72 bytes.
  .refine((p) => new TextEncoder().encode(p).length <= 72, "This password is too long")
  .refine((p) => !EASY_PASSWORDS.test(p), "This password is too easy to guess");
export const phoneSchema = z
  .string()
  .regex(/^[6-9]\d{9}$/, "Please enter a valid 10-digit phone number");
export const priceSchema = z.coerce.number().min(0, "Please enter a valid price");

export const signupSchema = z
  .object({
    displayName: z.string().trim().min(1, "Name is required").max(80),
    email: emailSchema,
    password: passwordSchema,
  })
  .refine((s) => !s.password.toLowerCase().includes(s.email.split("@")[0]) || s.email.indexOf("@") < 4, {
    path: ["password"],
    message: "Do not use your email in the password",
  });

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required").max(200),
  /** Only asked for when two-step login is on. */
  code: z.string().trim().max(20).optional(),
});

/** As people type it: with spaces, a leading 0 or +91. */
export const loosePhoneSchema = z
  .string()
  .transform((s) => s.replace(/[\s-]/g, "").replace(/^(\+91|0091|91(?=\d{10}$)|0)/, ""))
  .pipe(phoneSchema);
export const phoneLoginSchema = z.object({ phone: loosePhoneSchema, code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") });

const taxPercentSchema = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d{1,2})?$/, "Enter a percentage such as 5 or 12.5")
  .refine((value) => Number(value) <= 100, "Tax cannot be more than 100%");
export const percentToRate = (percent: string) => (Number(percent) / 100).toFixed(4);

export const menuItemSchema = z.object({
  name: z.string().trim().min(1, "Dish name is required"),
  description: z.string().trim().optional(),
  price: priceSchema,
  categoryId: z.string().uuid().optional().nullable(),
  // Empty means "use the restaurant's rate".
  taxPercent: z.literal("").or(taxPercentSchema).optional(),
  isVeg: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
});

export const tableSchema = z.object({
  name: z.string().trim().min(1, "Table name is required"),
  capacity: z.coerce.number().int().min(1, "Capacity must be at least 1").max(50, "Capacity must be 50 or fewer"),
});

/** Rupees typed into a form: digits only, so "1e5", "-1" and "" are refused. */
const rupees = (max = 9_999_999) =>
  z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,2})?$/, "Enter an amount such as 100 or 99.50")
    .transform(Number)
    .refine((n) => n <= max, "This amount is too large");
export const reasonSchema = z.string().trim().min(3, "Give a short reason").max(200);
const requestKeySchema = z.string().min(8).max(100).optional();
const gstinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, "Enter a valid 15-character GSTIN")
  .or(z.literal(""));

const optionsSchema = z
  .array(
    z.object({
      id: z.string().uuid().optional(),
      name: z.string().trim().min(1, "Every row needs a name").max(60),
      price: rupees(),
    }),
  )
  .max(30)
  .refine(
    (rows) => new Set(rows.map((r) => r.name.toLowerCase())).size === rows.length,
    "Two rows have the same name",
  );
export const variantsSchema = optionsSchema;
export const modifierGroupSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(60),
    minSelect: z.coerce.number().int().min(0).max(30),
    maxSelect: z.coerce.number().int().min(1, "At least 1 must be allowed").max(30),
    options: optionsSchema.refine((rows) => rows.length > 0, "Add at least one option"),
  })
  .refine((g) => g.minSelect <= g.maxSelect, { path: ["minSelect"], message: "Minimum is more than the maximum" })
  .refine((g) => g.minSelect <= g.options.length, { path: ["minSelect"], message: "There are not enough options" });

export const newStaffOrderSchema = z
  .object({
    orderType: z.enum(["dine_in", "takeaway", "delivery"]),
    tableId: z.string().uuid().optional(),
    areaId: z.string().uuid().optional(),
    address: z.string().trim().max(300).optional(),
    guestCount: z.number().int().min(1).max(500).optional(),
    guestName: z.string().trim().max(80).optional(),
    guestPhone: phoneSchema.or(z.literal("")).optional(),
  })
  .refine((o) => o.orderType !== "dine_in" || o.tableId, "Choose a table")
  .refine((o) => o.orderType !== "delivery" || (o.areaId && o.address && o.address.length >= 5), "Choose the area and enter the full address")
  .refine((o) => o.orderType !== "delivery" || (o.guestName && o.guestPhone), "The driver needs a name and a phone number");

export const voidItemSchema = z.object({ quantity: z.coerce.number().int().min(1), reason: reasonSchema });
export const reasonFormSchema = z.object({ reason: reasonSchema });
export const discountSchema = z
  .object({ type: z.enum(["amount", "percent"]), value: rupees(), reason: reasonSchema })
  .refine((d) => d.value > 0, { path: ["value"], message: "Enter more than 0" })
  .refine((d) => d.type === "amount" || d.value <= 100, { path: ["value"], message: "Cannot be more than 100%" });
export const billSchema = z.object({ name: z.string().trim().max(80), gstin: gstinSchema });

const methodSchema = z.enum(["cash", "upi", "card", "other"]);
export const paymentSchema = z.object({
  method: methodSchema,
  amount: rupees(),
  reference: z.string().trim().max(80).optional(),
  requestKey: requestKeySchema,
});
export const refundSchema = z.object({
  method: methodSchema,
  amount: rupees(),
  reason: reasonSchema,
  requestKey: requestKeySchema,
});
// `left` is what the page showed as still refundable, so an old page cannot give money back a second time.
export const refundOnlineSchema = refundSchema.omit({ method: true }).extend({ left: rupees() });
export const openShiftSchema = z.object({ openingCash: rupees() });
export const closeShiftSchema = z.object({ countedCash: rupees(), note: z.string().trim().max(300) });

export const outletSchema = z.object({
  name: z.string().trim().min(1, "Outlet name is required").max(80),
  address: z.string().trim().max(300),
  phone: phoneSchema.or(z.literal("")),
  gstin: gstinSchema,
  fssaiNumber: z.string().trim().regex(/^\d{14}$/, "Enter the 14-digit FSSAI number").or(z.literal("")),
  billPrefix: z.string().trim().toUpperCase().regex(/^[A-Z]{1,3}$/, "Use 1 to 3 letters"),
  isActive: z.boolean(),
  acceptingOrders: z.boolean(),
});

const accessShape = z.object({ role: z.enum(STAFF_ROLES), outletIds: z.array(z.string().uuid()).max(500) });
const hasOutlet = (s: z.infer<typeof accessShape>) => reachesAllOutlets(s.role) || s.outletIds.length > 0;
const outletRequired = { path: ["outletIds"], message: "Choose at least one outlet" };
export const staffAccessSchema = accessShape.refine(hasOutlet, outletRequired);
export const inviteSchema = accessShape.extend({ email: emailSchema }).refine(hasOutlet, outletRequired);

// ============ Materials ============

/** An amount of material: up to 3 decimals, digits only. */
const amountOf = (max = 999_999) =>
  z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,3})?$/, "Enter a quantity such as 2 or 0.25")
    .transform(Number)
    .refine((n) => n <= max, "This quantity is too large");
const positiveAmount = (max?: number) => amountOf(max).refine((n) => n > 0, "Enter a quantity more than 0");
const blankAsZero = z.string().transform((s) => s.trim() || "0").pipe(amountOf());
const optionalText = (max: number) => z.string().trim().max(max).transform((s) => s || null);
const checkbox = z.literal("on").optional().transform((v) => v === "on");
const daySchema = z
  .string()
  .refine((s) => s === "" || isDay(s), "Enter a valid date")
  .transform((s) => s || null);
const MAX_MONEY = 9_999_999;

/** Rows edited in the browser arrive as JSON in one field. */
const jsonRows = <T extends z.ZodType>(rows: T) =>
  z
    .string()
    .transform((text, ctx) => {
      try {
        return JSON.parse(text) as unknown;
      } catch {
        ctx.addIssue({ code: "custom", message: "The rows could not be read" });
        return z.NEVER;
      }
    })
    .pipe(rows);
const oncePerMaterial = (rows: { materialId: string }[]) => new Set(rows.map((r) => r.materialId)).size === rows.length;
const materialIdSchema = z.string().uuid("Choose a material in every row");
const unitSchema = z.string().min(1, "Choose a unit in every row").max(30);
const totalFits = (rows: { quantity: number; price?: number }[]) =>
  rows.reduce((sum, r) => sum + lineAmount(r.quantity, r.price ?? 0), 0) <= MAX_MONEY * 100;

export const materialSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  code: optionalText(30),
  category: optionalText(40),
  unit: z.enum(STOCK_UNITS),
  storagePlace: optionalText(60),
  isActive: checkbox,
  packs: jsonRows(
    z
      .array(z.object({ name: z.string().trim().min(1, "Every pack needs a name").max(30), size: positiveAmount(100_000) }))
      .max(20)
      .refine((p) => new Set(p.map((r) => r.name.toLowerCase())).size === p.length, "Two packs have the same name"),
  ),
});
export const stockLevelsSchema = z.object({ minStock: blankAsZero, reorderQuantity: blankAsZero });
export const openingStockSchema = z
  .object({ quantity: positiveAmount(), unitCost: rupees() })
  .refine((o) => o.quantity * o.unitCost <= MAX_MONEY, { path: ["unitCost"], message: "This amount is too large" });
export const recipeSchema = z.object({
  lines: jsonRows(
    z
      .array(z.object({ materialId: materialIdSchema, quantity: positiveAmount(), unit: z.enum(STOCK_UNITS, "Choose a unit in every row") }))
      .max(60)
      .refine(oncePerMaterial, "A material is in the recipe twice"),
  ),
});

export const batchRecipeSchema = recipeSchema.extend({ batchSize: positiveAmount() });
export const batchSchema = z.object({ quantity: positiveAmount(), requestKey: requestKeySchema });
export const transferSchema = z.object({
  toOutletId: z.string().uuid("Choose an outlet"),
  note: optionalText(300),
  lines: jsonRows(
    z
      .array(z.object({ materialId: materialIdSchema, unit: unitSchema, quantity: positiveAmount() }))
      .min(1, "Add at least one material")
      .max(200)
      .refine(oncePerMaterial, "A material is in the list twice"),
  ),
  requestKey: requestKeySchema,
});
/** Quantities here come from the app with four decimals, so they are not the usual typed amounts. */
export const receiveTransferSchema = z
  .array(z.object({ materialId: materialIdSchema, quantity: z.string().trim().regex(/^\d+(\.\d{1,4})?$/, "Enter how much arrived, 0 if nothing").transform(Number) }))
  .min(1)
  .max(200);

export const supplierSchema = z.object({
  name: z.string().trim().min(1, "Supplier name is required").max(100),
  contactName: optionalText(80),
  phone: phoneSchema.or(z.literal("")).transform((s) => s || null),
  email: emailSchema.or(z.literal("")).transform((s) => s || null),
  address: optionalText(300),
  gstin: gstinSchema.transform((s) => s || null),
  paymentDays: z.coerce.number().int().min(0).max(365, "Use 365 days or fewer"),
  isActive: checkbox,
  prices: jsonRows(
    z
      .array(z.object({ materialId: materialIdSchema, unit: unitSchema, price: rupees() }))
      .max(500)
      .refine(oncePerMaterial, "A material is in the list twice"),
  ),
});
const supplierIdSchema = z.string().uuid("Choose a supplier");
export const purchaseOrderSchema = z.object({
  supplierId: supplierIdSchema,
  expectedOn: daySchema,
  note: optionalText(300),
  lines: jsonRows(
    z
      .array(z.object({ materialId: materialIdSchema, unit: unitSchema, quantity: positiveAmount(), price: rupees() }))
      .min(1, "Add at least one material")
      .max(200)
      .refine(oncePerMaterial, "A material is on the order twice")
      .refine(totalFits, "The total is too large"),
  ),
  requestKey: requestKeySchema,
});
export const receiptSchema = z.object({
  supplierId: supplierIdSchema.or(z.literal("")).optional(),
  // A connected supplier's invoice has its own page, so that form does not ask for a number.
  supplierBillNumber: optionalText(40).optional(),
  note: optionalText(300),
  lines: jsonRows(
    z
      .array(
        z.object({
          materialId: materialIdSchema,
          unit: unitSchema,
          quantity: blankAsZero,
          rejectedQuantity: blankAsZero.optional(),
          // Not asked for when a connected supplier delivers: the agreed price counts.
          price: rupees().optional(),
          batch: optionalText(40).optional(),
          expiresOn: daySchema.optional(),
        }),
      )
      .min(1, "Add at least one material")
      .max(200)
      .refine(totalFits, "The total is too large"),
  ),
  requestKey: requestKeySchema,
});

export const wasteSchema = z.object({
  target: z.string().regex(/^(material|dish|size):[0-9a-f-]{36}$/, "Choose what was wasted"),
  quantity: positiveAmount(),
  unit: z.string().max(30).optional(),
  reason: z.enum(CHOOSABLE_REASONS as [string, ...string[]]).transform((r) => r as (typeof CHOOSABLE_REASONS)[number]),
  note: z.string().trim().max(200),
  requestKey: requestKeySchema,
});
/** One field per material; an empty one was not counted, which is different from 0. */
export const stockCountSchema = z.object({
  note: z.string().trim().max(300),
  lines: jsonRows(
    z
      .array(z.object({ materialId: materialIdSchema, counted: amountOf(100_000_000) }))
      .min(1, "Count at least one material")
      .max(2000)
      .refine(oncePerMaterial, "A material was counted twice"),
  ),
});

// ============ Loyalty ============

export const loyaltyRulesSchema = z.object({
  loyaltyEarn: z.coerce.number().int().min(0).max(100, "Use 100 points or fewer"),
  loyaltyPointValue: rupees(1000).transform((n) => n.toFixed(2)),
  loyaltyMinPoints: z.coerce.number().int().min(1).max(100_000),
});
export const adjustPointsSchema = z.object({
  phone: loosePhoneSchema,
  points: z.coerce.number().int().min(-1_000_000).max(1_000_000).refine((n) => n !== 0, "Enter a number of points"),
  note: reasonSchema,
});
export const guestSchema = z.object({
  name: optionalText(80),
  phone: z.literal("").transform(() => null).or(loosePhoneSchema),
});
export const usePointsSchema = z.object({ points: z.coerce.number().int().min(0).max(100_000_000) });

export const apiKeySchema = z.object({ name: z.string().trim().min(1, "Give the key a name").max(60) });

// ============ Attendance and salary ============

const requiredDay = z.string().refine((s) => isDay(s), "Enter a valid date");
export const monthSchema = z.string().refine((s) => isDay(s) && s.endsWith("-01"), "Choose a month");
export const employeeSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(80),
    phone: z.literal("").transform(() => null).or(loosePhoneSchema),
    job: optionalText(60),
    payType: z.enum(PAY_TYPES),
    payRate: rupees().refine((n) => n > 0, "Enter the pay").transform((n) => n.toFixed(2)),
    joinedOn: requiredDay,
    leftOn: daySchema,
    userId: z.literal("").transform(() => null).or(z.string().uuid()),
  })
  .refine((e) => !e.leftOn || e.leftOn >= e.joinedOn, { path: ["leftOn"], message: "The last day is before the first day" });
/** "8", "7.5" or "7:30"; empty when nobody wrote hours down. */
const hoursSchema = z
  .string()
  .trim()
  .transform((s, ctx) => {
    if (s === "") return null;
    const clock = /^(\d{1,2}):([0-5]\d)$/.exec(s);
    const minutes = clock ? Number(clock[1]) * 60 + Number(clock[2]) : /^\d{1,2}(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 60) : NaN;
    if (!(minutes <= 1440)) {
      ctx.addIssue({ code: "custom", message: "Enter hours such as 8, 7.5 or 7:30" });
      return z.NEVER;
    }
    return minutes;
  });
export const attendanceSchema = z.object({
  day: requiredDay,
  marks: z
    .array(
      z.object({
        employeeId: z.string().uuid(),
        status: z.literal("").transform(() => null).or(z.enum(ATTENDANCE_STATUSES)),
        minutes: hoursSchema,
      }),
    )
    .max(1000),
});
export const advanceSchema = z.object({
  amount: rupees().refine((n) => n > 0, "Enter more than 0"),
  paidOn: requiredDay,
  note: optionalText(200),
  requestKey: requestKeySchema,
});
export const salarySchema = z.object({
  earned: rupees(),
  extra: rupees(),
  deduction: rupees(),
  advance: rupees(),
  method: z.enum(["cash", "upi", "bank"]),
  paidOn: requiredDay,
  note: optionalText(200),
});

/** Cart contents arrive from the browser, so quantities must never be trusted. */
export const cartLinesSchema = z
  .array(
    z.object({
      menuItemId: z.string().uuid(),
      variantId: z.string().uuid().optional(),
      modifierIds: z
        .array(z.string().uuid())
        .max(30)
        .default([])
        .transform((ids) => [...new Set(ids)]),
      note: z.string().trim().max(200).optional(),
      quantity: z.number().int().min(1).max(MAX_ITEM_QUANTITY),
    }),
  )
  .min(1)
  .max(100);
export type CartLine = z.input<typeof cartLinesSchema>[number];
/** An order a device kept while it was offline. What is in it is checked again like any other order. */
export const waitingOrderSchema = z.object({
  key: z.string().min(16).max(100),
  outletId: z.string().uuid(),
  order: z.union([
    z.object({ orderId: z.string().uuid() }),
    z.object({ orderType: z.enum(["dine_in", "takeaway", "delivery"]), tableId: z.string().uuid().optional() }),
  ]),
  guest: z.object({
    guestCount: z.number().optional(),
    guestName: z.string().optional(),
    guestPhone: z.string().optional(),
    areaId: z.string().optional(),
    address: z.string().optional(),
  }),
  lines: cartLinesSchema,
});

const guestNameSchema = z.string().trim().min(1, "Name is required").max(80);
export const guestCheckoutSchema = z.discriminatedUnion("orderType", [
  // At the table the food finds its guest anyway. The table itself comes from the scanned code.
  z.object({
    orderType: z.literal("dine_in"),
    guestName: z.string().trim().max(80).default(""),
    guestPhone: loosePhoneSchema.or(z.literal("")).default(""),
  }),
  z.object({ orderType: z.literal("takeaway"), outletId: z.string().uuid(), guestName: guestNameSchema, guestPhone: loosePhoneSchema }),
  z.object({
    orderType: z.literal("delivery"),
    outletId: z.string().uuid(),
    guestName: guestNameSchema,
    guestPhone: loosePhoneSchema,
    areaId: z.string("Choose your area").uuid("Choose your area"),
    address: z.string("Enter your address").trim().min(5, "Enter your full address").max(300),
  }),
]);

const blankMoney = z.string().transform((s) => s.trim() || "0").pipe(rupees());
export const deliveryAreaSchema = z.object({
  name: z.string().trim().min(1, "Name the area").max(80),
  charge: blankMoney,
  minOrder: blankMoney,
  freeFrom: z.string().transform((s) => s.trim() || null).pipe(rupees().nullable()),
  isActive: checkbox,
});

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time such as 19:30");
export const bookingRulesSchema = z
  .object({
    takesBookings: checkbox,
    bookingFrom: timeSchema,
    bookingTo: timeSchema,
    bookingMinutes: z.coerce.number().int().min(30, "At least 30 minutes").max(360, "At most 6 hours"),
  })
  .refine((r) => r.bookingFrom < r.bookingTo, { path: ["bookingTo"], message: "The last time must be after the first" });
export const bookingSchema = z.object({
  guestName: guestNameSchema,
  guestPhone: loosePhoneSchema,
  partySize: z.coerce.number().int().min(1, "At least 1 person").max(100, "Please call us for such a large group"),
  day: z.string().refine(isDay, "Choose a day"),
  time: timeSchema,
  note: optionalText(200).optional(),
  requestKey: requestKeySchema,
});

export const paymentAccountSchema = z.object({
  keyId: z.string().trim().regex(/^rzp_(test|live)_[A-Za-z0-9]{6,40}$/, "The key id starts with rzp_live_ or rzp_test_"),
  keySecret: z.string().trim().max(100),
  webhookSecret: z.string().trim().max(100).refine((s) => s === "" || s.length >= 12, "Use at least 12 characters"),
  enabled: checkbox,
});

// Restaurants live at /<slug>, so these would clash with the app's own pages
// (or ones the product plan reserves).
export const RESERVED_SLUGS = new Set([
  "book", "dev", "features", "files", "forgot-password", "health", "home", "reset-password", "restaurants", "robots.txt",
  "sitemap.xml", "verify-email",
  "about", "account", "admin", "api", "app", "auth", "billing", "blog", "contact", "dashboard", "demo",
  "help", "invite", "login", "logout", "manager", "onboarding", "owner", "pricing", "privacy", "public", "settings",
  "signup", "static", "status", "supplier", "suppliers", "support", "terms", "uploads", "www",
]);

const stateSchema = z.string().refine((code) => Object.hasOwn(STATES, code), "Choose your state");
const brandColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Must be a hex color like #ff5733");

function isValidTimeZone(timeZone: string) {
  try {
    new Intl.DateTimeFormat("en-IN", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export const tenantSettingsSchema = z.object({
  name: z.string().trim().min(1, "Restaurant name is required"),
  address: z.string().trim(),
  phone: phoneSchema.or(z.literal("")),
  brandColor: brandColorSchema,
  taxPercent: taxPercentSchema,
  legalName: z.string().trim().max(120),
  billFooter: z.string().trim().max(200),
  cashierDiscountLimit: z.coerce.number().int().min(0).max(100, "Cannot be more than 100%"),
  managerPurchaseLimit: rupees().transform((n) => n.toFixed(2)),
  pricesIncludeTax: z.boolean(),
  roundOff: z.boolean(),
  // Requires Region/City form: Postgres reads bare offsets like "+05:30" with the opposite sign.
  timezone: z
    .string()
    .regex(/^(UTC|[A-Za-z_]+\/[A-Za-z0-9_+/-]+)$/, "Choose a time zone")
    .refine(isValidTimeZone, "Choose a time zone"),
});

export const tenantSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, "Slug can only contain lowercase letters, numbers, and hyphens")
    .refine((slug) => !RESERVED_SLUGS.has(slug), "This name is reserved, please choose another"),
  name: z.string().trim().min(1, "Restaurant name is required"),
  phone: phoneSchema,
  state: stateSchema,
  planId: z.string().uuid("Choose a plan"),
});

// ============ Selling the platform ============

const blankAsNull = <T extends z.ZodType<unknown, string>>(schema: T) =>
  z.string().trim().transform((s) => s || null).pipe(schema.nullable());
const wholeNumber = (max = 1_000_000) =>
  z.string().trim().regex(/^\d+$/, "Enter a whole number").transform(Number).refine((n) => n <= max, "This number is too large");
const intervalSchema = z.enum(["monthly", "yearly"]);

export const billingDetailsSchema = z
  .object({
    billingName: z.string().trim().min(1, "Enter the name for the invoice").max(120),
    billingEmail: emailSchema,
    billingAddress: z.string().trim().min(5, "Enter the address for the invoice").max(300),
    billingGstin: gstinSchema,
    billingState: stateSchema,
  })
  .refine((b) => !b.billingGstin || b.billingGstin.startsWith(b.billingState), {
    path: ["billingState"],
    message: "This GSTIN belongs to another state",
  });
export const choosePlanSchema = z.object({ planId: z.string().uuid(), interval: intervalSchema });
export const documentSchema = z
  .object({ kind: z.enum(DOCUMENT_KINDS), number: z.string().trim().toUpperCase().max(20), expiresOn: daySchema })
  .superRefine((d, ctx) => {
    const rules = {
      gst: [/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, "Enter the 15-character GSTIN"],
      fssai: [/^\d{14}$/, "Enter the 14-digit FSSAI number"],
      pan: [/^[A-Z]{5}\d{4}[A-Z]$/, "Enter the 10-character PAN"],
    } as const;
    const [pattern, message] = rules[d.kind];
    if (!pattern.test(d.number)) ctx.addIssue({ code: "custom", path: ["number"], message });
    if (d.kind === "fssai" && !d.expiresOn) {
      ctx.addIssue({ code: "custom", path: ["expiresOn"], message: "Enter the date the licence ends" });
    }
  });
export const leadSchema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(80),
  restaurant: z.string().trim().min(1, "Enter your restaurant's name").max(120),
  phone: phoneSchema,
  email: emailSchema.or(z.literal("")),
  city: optionalText(80),
  message: optionalText(1000),
});
const messageSchema = z.string().trim().min(3, "Write a few words").max(5000);
export const ticketSchema = z.object({
  subject: z.string().trim().min(3, "Enter a short title").max(120),
  priority: z.enum(["low", "normal", "urgent"]),
  body: messageSchema,
});
export const replySchema = z.object({ body: messageSchema });
export const businessSetupSchema = z.object({
  legalName: z.string().trim().max(120),
  address: z.string().trim().min(5, "Enter the address").max(300),
  phone: phoneSchema,
  gstin: gstinSchema,
  fssaiNumber: z.string().trim().regex(/^\d{14}$/, "Enter the 14-digit FSSAI number").or(z.literal("")),
});
export const taxSetupSchema = z.object({ taxPercent: taxPercentSchema, pricesIncludeTax: checkbox });

export const planSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(40),
  description: z.string().trim().max(200),
  monthlyPrice: blankAsNull(rupees()),
  yearlyPrice: blankAsNull(rupees()),
  maxOutlets: blankAsNull(wholeNumber()),
  maxStaff: blankAsNull(wholeNumber()),
  maxOrders: blankAsNull(wholeNumber()),
  modules: z.array(z.enum(MODULES)),
  rank: wholeNumber(1000),
  isPublic: checkbox,
});
export const platformSettingsSchema = z
  .object({
    productName: z.string().trim().min(1, "Enter a name").max(60),
    legalName: optionalText(120),
    address: optionalText(300),
    gstin: gstinSchema.transform((s) => s || null),
    stateCode: stateSchema.or(z.literal("")).transform((s) => s || null),
    sacCode: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code"),
    gstPercent: taxPercentSchema,
    invoicePrefix: z.string().trim().toUpperCase().regex(/^[A-Z]{1,3}$/, "Use 1 to 3 letters"),
    supportEmail: emailSchema.or(z.literal("")).transform((s) => s || null),
    supportPhone: optionalText(30),
    bankDetails: optionalText(500),
    trialDays: wholeNumber(365),
    graceDays: wholeNumber(60),
  })
  .refine((s) => !s.gstin || (s.legalName && s.address && s.stateCode === s.gstin.slice(0, 2)), {
    path: ["gstin"],
    message: "To charge GST, also fill in the registered name, the address and the state of this GSTIN",
  });
export const manualPaymentSchema = z.object({
  method: z.enum(["bank", "upi", "cheque", "cash"]),
  reference: z.string().trim().min(3, "Enter the bank or UPI reference").max(80),
});
export const trialSchema = z.object({ day: z.string().refine(isDay, "Enter a valid date"), reason: reasonSchema });
export const customPriceSchema = z.object({
  planId: z.string().uuid(),
  interval: intervalSchema,
  price: blankAsNull(rupees()),
});
export const reviewSchema = z.object({ note: z.string().trim().max(300) });
export const leadUpdateSchema = z.object({
  status: z.enum(["new", "contacted", "won", "lost"]),
  note: optionalText(1000),
});
export const platformRoleSchema = z.object({ role: z.enum(PLATFORM_ROLES).or(z.literal("")).transform((r) => r || null) });
export const announcementSchema = z.object({
  message: z.string().trim().min(3, "Write the message").max(300),
  days: wholeNumber(60).refine((n) => n > 0, "At least 1 day"),
});

/** Flattens a zod safeParse error into a `{ field: message }` map for form display. */
// ============ Supplier network ============

/** Collects fields named "quantity:<id>", "price:<id>" and so on into one row for each id. */
export function rowsFrom(form: FormData, fields: string[]) {
  const rows = new Map<string, Record<string, string>>();
  for (const [key, value] of form) {
    const [field, id] = key.split(":");
    if (!id || !fields.includes(field) || typeof value !== "string") continue;
    rows.set(id, { ...rows.get(id), id, [field]: value });
  }
  return [...rows.values()];
}
const idSchema = z.string().uuid("This was not found. Load the page again");
const loosePhoneOrEmpty = z.string().trim().transform((s) => s || null).pipe(loosePhoneSchema.nullable());

export const newOrganizationSchema = z.object({
  name: z.string().trim().min(2, "Enter the company name").max(100),
  email: emailSchema,
  phone: loosePhoneOrEmpty,
});
export const organizationSchema = newOrganizationSchema
  .extend({
    legalName: optionalText(120),
    address: optionalText(300),
    gstin: gstinSchema.transform((s) => s || null),
    stateCode: stateSchema.or(z.literal("")).transform((s) => s || null),
    deliveryAreas: z
      .string()
      .max(3000)
      .transform((text) => [...new Set(text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean))])
      .pipe(z.array(z.string().max(60, "One delivery area is too long. Put a comma between areas")).max(100, "Use 100 areas or fewer")),
    paymentDetails: optionalText(500),
    invoicePrefix: z
      .string()
      .trim()
      .toUpperCase()
      // With the year and number this stays within the 16 characters GST allows.
      .regex(/^[A-Z0-9]{1,4}$/, "Use 1 to 4 letters or digits for the invoice numbers")
      .refine((s) => s !== "CN" && s !== "DN", "CN and DN are used for credit notes and delivery notes"),
  })
  .refine((o) => !o.gstin || (o.address && o.stateCode === o.gstin.slice(0, 2)), {
    path: ["gstin"],
    message: "With a GSTIN, also fill in the address and the state of this GSTIN",
  });
export const colleagueSchema = z.object({ email: emailSchema, role: z.enum(SUPPLIER_ROLES) });
export const supplierInviteSchema = z.object({ email: emailSchema.or(z.literal("")).transform((s) => s || null) });

export const productSchema = z.object({
  name: z.string().trim().min(1, "Product name is required").max(80),
  code: optionalText(30),
  category: optionalText(40),
  pack: z.string().trim().min(1, "Enter the pack, such as Bag, Box or kg").max(20),
  size: positiveAmount(100_000),
  unit: z.enum(STOCK_UNITS),
  price: rupees(),
  gstRate: taxPercentSchema.transform(percentToRate),
  hsnCode: z.string().trim().regex(/^(\d{4}|\d{6}|\d{8})?$/, "An HSN code has 4, 6 or 8 digits").transform((s) => s || null),
  isActive: checkbox,
});
export const termsSchema = z.object({
  creditLimit: z.literal("").transform(() => null).or(rupees()),
  paymentDays: wholeNumber(365),
});
const filled = (field: string) => (rows: Record<string, string>[]) => rows.filter((r) => r[field]?.trim());
const rawRows = z.array(z.record(z.string(), z.string())).max(1000);
export const privatePricesSchema = z.object({
  prices: rawRows.transform(filled("price")).pipe(z.array(z.object({ id: idSchema, price: rupees() }))),
});
export const productLinksSchema = z.object({
  links: rawRows
    .transform(filled("material"))
    .pipe(z.array(z.object({ id: idSchema, material: z.literal("new").or(z.string().uuid("Choose a material in the list")) }))),
});
export const answerSchema = z.object({
  lines: z
    .array(z.object({ id: idSchema, quantity: blankAsZero, price: rupees() }))
    .min(1)
    .max(200)
    .refine(totalFits, "The total is too large"),
  promisedOn: daySchema,
  note: optionalText(300),
  overLimit: checkbox,
});
export const supplierDeliverySchema = z.object({
  lines: z
    .array(z.object({ id: idSchema, quantity: blankAsZero, batch: optionalText(40), expiresOn: daySchema }))
    .min(1, "Nothing is left to deliver")
    .max(200),
  driverName: optionalText(80),
  driverPhone: loosePhoneOrEmpty,
  vehicle: optionalText(40),
  note: optionalText(300),
  leaveNow: checkbox,
  requestKey: requestKeySchema,
});
export const supplierBillSchema = z.object({
  gst: z.array(z.object({ id: idSchema, gst: taxPercentSchema.transform(percentToRate) })).max(200),
  note: optionalText(300),
  requestKey: requestKeySchema,
});
export const supplierPaymentSchema = z.object({
  amount: rupees().refine((n) => n > 0, "Enter an amount more than 0"),
  method: z.enum(SUPPLIER_PAYMENT_METHODS),
  reference: optionalText(60),
  paidOn: z.string().refine(isDay, "Enter the date of the payment"),
  requestKey: requestKeySchema,
});

export function flattenZodErrors(error: z.ZodError) {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = issue.path.join(".");
    if (!errors[field]) errors[field] = issue.message;
  }
  return errors;
}
