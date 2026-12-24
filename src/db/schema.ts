import { sql } from "drizzle-orm";
import {
  pgTable,
  uuid,
  text,
  boolean,
  numeric,
  integer,
  bigint,
  timestamp,
  uniqueIndex,
  index,
  primaryKey,
  jsonb,
  date,
  check,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import type { AdapterAccountType } from "next-auth/adapters";
import type { TaxLine } from "@/lib/money";
import { DOCUMENT_KINDS, MODULES, PLATFORM_ROLES } from "@/lib/platform";
import { STOCK_UNITS, WASTE_REASONS } from "@/lib/stock";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();
const money = (name: string) => numeric(name, { precision: 10, scale: 2 });
const rate = (name: string) => numeric(name, { precision: 5, scale: 4 });
/** Amounts of material, and what they are worth. Four decimals keep a gram of salt from costing nothing. */
const stock = (name: string) => numeric(name, { precision: 16, scale: 4 });
const quantity = (name: string) => numeric(name, { precision: 12, scale: 3 });

// ============ Platform-level ============

export const tenants = pgTable("tenants", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  logoUrl: text("logo_url"),
  brandColor: text("brand_color"),
  address: text("address"),
  phone: text("phone"),
  taxRate: numeric("tax_rate", { precision: 5, scale: 4 }).notNull().default("0.10"),
  currency: text("currency").notNull().default("INR"),
  // IANA name. Decides where one business day ends and the next begins in reports.
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  // Registered business name for bills, when it differs from the trading name.
  legalName: text("legal_name"),
  pricesIncludeTax: boolean("prices_include_tax").notNull().default(false),
  roundOff: boolean("round_off").notNull().default(false),
  billFooter: text("bill_footer"),
  // Cashiers may give discounts up to this percentage; more needs a manager.
  cashierDiscountLimit: integer("cashier_discount_limit").notNull().default(10),
  // Managers may approve purchase orders up to this amount; more needs an owner.
  managerPurchaseLimit: money("manager_purchase_limit").notNull().default("10000"),
  // Our own check of the business papers. A new restaurant can work while it waits.
  approval: text("approval", { enum: ["applied", "approved", "rejected"] }).notNull().default("applied"),
  approvalNote: text("approval_note"),
  suspendedAt: timestamp("suspended_at", { withTimezone: true }),
  suspendReason: text("suspend_reason"),
  // A closed restaurant is hidden, never deleted: its bills must be kept.
  closedAt: timestamp("closed_at", { withTimezone: true }),
  // Steps of the guided setup that leave no other trace, such as "tax checked".
  setupDone: jsonb("setup_done").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash"),
  // Must be keyed `name`: the Auth.js Drizzle adapter reads and writes users.name.
  name: text("display_name"),
  phone: text("phone"),
  // Only for people who run the platform. Everyone else's access is entirely
  // determined by rows in `memberships`.
  platformRole: text("platform_role", { enum: PLATFORM_ROLES }),
  emailVerified: timestamp("email_verified", { withTimezone: true }),
  image: text("image"),
  disabledAt: timestamp("disabled_at", { withTimezone: true }),
  // Logins carry this number; raising it ends all of them at once.
  sessionVersion: integer("session_version").notNull().default(1),
  // Two-step login. The secret is encrypted; it only counts once `totpEnabledAt` is set.
  totpSecret: text("totp_secret"),
  totpEnabledAt: timestamp("totp_enabled_at", { withTimezone: true }),
  // Time step of the last accepted code, so a code works once.
  totpLastStep: bigint("totp_last_step", { mode: "number" }).notNull().default(0),
  recoveryCodes: jsonb("recovery_codes").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("users_email_lower_unique").on(sql`lower(${t.email})`)]);

// ============ Auth.js core tables (Drizzle adapter contract) ============

export const accounts = pgTable(
  "accounts",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").$type<AdapterAccountType>().notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (account) => [
    primaryKey({ columns: [account.provider, account.providerAccountId] }),
  ],
);

export const sessions = pgTable("sessions", {
  sessionToken: text("session_token").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { withTimezone: true }).notNull(),
});

export const verificationTokens = pgTable(
  "verification_tokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { withTimezone: true }).notNull(),
  },
  (vt) => [primaryKey({ columns: [vt.identifier, vt.token] })],
);

// ============ Tenant membership ============

export const memberships = pgTable(
  "memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    role: text("role", {
      enum: ["owner", "manager", "cashier", "waiter", "kitchen", "storekeeper", "accountant", "customer"],
    }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("memberships_user_tenant_unique").on(t.userId, t.tenantId),
    index("idx_memberships_tenant").on(t.tenantId),
    index("idx_memberships_user").on(t.userId),
  ],
);

// ============ Outlets, staff access and audit ============

/** A branch. Tables, orders, bills, shifts and (later) stock all belong to one. */
export const outlets = pgTable(
  "outlets",
  {
    id: id(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    address: text("address"),
    phone: text("phone"),
    // Per outlet, because branches in different states have different GSTINs
    // and every kitchen has its own FSSAI licence.
    gstin: text("gstin"),
    fssaiNumber: text("fssai_number"),
    // Starts every bill number, keeping the numbers unique across outlets.
    billPrefix: text("bill_prefix").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    acceptingOrders: boolean("accepting_orders").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("outlets_tenant_name_unique").on(t.tenantId, t.name),
    uniqueIndex("outlets_tenant_prefix_unique").on(t.tenantId, t.billPrefix),
  ],
);

/** Which outlets a staff member works at. Owners and accountants reach all of them without rows here. */
export const outletMembers = pgTable(
  "outlet_members",
  {
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    outletId: uuid("outlet_id")
      .notNull()
      .references(() => outlets.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.membershipId, t.outletId] })],
);

export const invitations = pgTable(
  "invitations",
  {
    id: id(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role", { enum: ["owner", "manager", "cashier", "waiter", "kitchen", "storekeeper", "accountant"] }).notNull(),
    outletIds: uuid("outlet_ids").array().notNull(),
    // Only a hash is stored, so a leaked database does not leak working links.
    tokenHash: text("token_hash").notNull().unique(),
    invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("invitations_open_unique").on(t.tenantId, t.email).where(sql`${t.acceptedAt} IS NULL`)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    outletId: uuid("outlet_id").references(() => outlets.id, { onDelete: "set null" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    summary: text("summary").notNull(),
    orderId: uuid("order_id"),
    createdAt: createdAt(),
  },
  (t) => [index("idx_audit_logs_tenant_created").on(t.tenantId, t.createdAt)],
);

/** Gap-free running numbers. `period` is a day for kitchen tickets, a financial year for bills. */
export const outletCounters = pgTable(
  "outlet_counters",
  {
    outletId: uuid("outlet_id")
      .notNull()
      .references(() => outlets.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["ticket", "bill", "credit", "order", "receipt"] }).notNull(),
    period: text("period").notNull(),
    lastNumber: integer("last_number").notNull(),
  },
  (t) => [primaryKey({ columns: [t.outletId, t.kind, t.period] })],
);

// ============ Tenant-scoped domain tables ============

export const menuCategories = pgTable(
  "menu_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("idx_menu_categories_tenant").on(t.tenantId)],
);

export const menuItems = pgTable(
  "menu_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").references(() => menuCategories.id, {
      onDelete: "set null",
    }),
    name: text("name").notNull(),
    description: text("description"),
    price: numeric("price", { precision: 10, scale: 2 }).notNull(),
    imageUrl: text("image_url"),
    isAvailable: boolean("is_available").notNull().default(true),
    isVeg: boolean("is_veg"),
    // Overrides the restaurant's tax rate for this dish when set.
    taxRate: rate("tax_rate"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_menu_items_tenant_available").on(t.tenantId, t.isAvailable),
  ],
);

/** Sizes such as half and full. When a dish has any, one must be chosen and its price replaces the dish price. */
export const itemVariants = pgTable(
  "item_variants",
  {
    id: id(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    menuItemId: uuid("menu_item_id")
      .notNull()
      .references(() => menuItems.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    price: money("price").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [uniqueIndex("item_variants_item_name_unique").on(t.menuItemId, t.name)],
);

/** A reusable question such as "Extra toppings" that can be attached to many dishes. */
export const modifierGroups = pgTable(
  "modifier_groups",
  {
    id: id(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    minSelect: integer("min_select").notNull().default(0),
    maxSelect: integer("max_select").notNull().default(1),
  },
  (t) => [uniqueIndex("modifier_groups_tenant_name_unique").on(t.tenantId, t.name)],
);

export const modifiers = pgTable(
  "modifiers",
  {
    id: id(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => modifierGroups.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    price: money("price").notNull().default("0"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [uniqueIndex("modifiers_group_name_unique").on(t.groupId, t.name)],
);

export const menuItemModifierGroups = pgTable(
  "menu_item_modifier_groups",
  {
    menuItemId: uuid("menu_item_id")
      .notNull()
      .references(() => menuItems.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => modifierGroups.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.menuItemId, t.groupId] })],
);

export const tables = pgTable(
  "tables",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    outletId: uuid("outlet_id")
      .notNull()
      .references(() => outlets.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    capacity: integer("capacity").notNull().default(4),
    status: text("status", {
      enum: ["available", "occupied", "reserved", "cleaning"],
    })
      .notNull()
      .default("available"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("tables_outlet_name_unique").on(t.outletId, t.name),
    index("idx_tables_tenant_status").on(t.tenantId, t.status),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    outletId: uuid("outlet_id")
      .notNull()
      .references(() => outlets.id, { onDelete: "no action" }),
    // "online" is the customer's own checkout; "staff" was taken by an employee.
    source: text("source", { enum: ["online", "staff"] }).notNull().default("online"),
    openedBy: uuid("opened_by").references(() => users.id, { onDelete: "set null" }),
    guestCount: integer("guest_count"),
    // Null for guest checkout — guests are identified by guestName/guestPhone only.
    customerId: uuid("customer_id").references(() => users.id, { onDelete: "set null" }),
    guestName: text("guest_name"),
    guestPhone: text("guest_phone"),
    status: text("status", {
      enum: ["pending", "preparing", "ready", "completed", "cancelled"],
    })
      .notNull()
      .default("pending"),
    paymentStatus: text("payment_status", {
      enum: ["pending", "partial", "paid", "failed", "refunded"],
    })
      .notNull()
      .default("pending"),
    paymentGatewayOrderId: text("payment_gateway_order_id"),
    paymentGatewayPaymentId: text("payment_gateway_payment_id"),
    // Tax rules are copied from the restaurant when the order opens, so changing
    // a setting mid-service never changes an open bill.
    pricesIncludeTax: boolean("prices_include_tax").notNull().default(false),
    roundsTotal: boolean("rounds_total").notNull().default(false),
    discountType: text("discount_type", { enum: ["amount", "percent"] }),
    discountValue: money("discount_value"),
    discountReason: text("discount_reason"),
    // Kept in step with order_items by recalculateOrder().
    discount: money("discount").notNull().default("0"),
    roundOff: money("round_off").notNull().default("0"),
    cancelReason: text("cancel_reason"),
    subtotal: numeric("subtotal", { precision: 10, scale: 2 }).notNull(),
    tax: numeric("tax", { precision: 10, scale: 2 }).notNull(),
    total: numeric("total", { precision: 10, scale: 2 }).notNull(),
    orderType: text("order_type", { enum: ["dine_in", "takeaway"] })
      .notNull()
      .default("dine_in"),
    // tableId links to the tables master data; tableNumber stays as a display
    // snapshot of the table's name at order time (same pattern as
    // orderItems.nameSnapshot) so this column keeps working even if a table
    // is later renamed or deleted, and for tenants with no tables configured.
    tableId: uuid("table_id").references(() => tables.id, { onDelete: "set null" }),
    tableNumber: text("table_number"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_orders_outlet_status").on(t.outletId, t.status),
    index("idx_orders_table").on(t.tableId),
    index("idx_orders_tenant_status").on(t.tenantId, t.status),
    index("idx_orders_tenant_created").on(t.tenantId, t.createdAt),
    index("idx_orders_customer").on(t.customerId),
  ],
);

/**
 * One "send to kitchen" (KOT). An order that stays open at a table collects
 * several. A "cancel" ticket tells the kitchen to stop items already sent.
 */
export const kitchenTickets = pgTable(
  "kitchen_tickets",
  {
    id: id(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    outletId: uuid("outlet_id")
      .notNull()
      .references(() => outlets.id, { onDelete: "no action" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["new", "cancel"] }).notNull().default("new"),
    number: integer("number").notNull(),
    businessDate: date("business_date").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    // Set when the kitchen has seen a cancel ticket.
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    requestKey: text("request_key"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("kitchen_tickets_number_unique").on(t.outletId, t.businessDate, t.number),
    uniqueIndex("kitchen_tickets_request_unique").on(t.tenantId, t.requestKey),
    index("idx_kitchen_tickets_order").on(t.orderId),
  ],
);

export type ModifierSnapshot = { id: string; name: string; price: string };

export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    // Denormalized from orders.tenantId so analytics aggregations can filter
    // this table directly without joining back to orders for tenant scoping.
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    menuItemId: uuid("menu_item_id").references(() => menuItems.id, {
      onDelete: "set null",
    }),
    // Frozen at order time so editing a dish later never rewrites past orders.
    nameSnapshot: text("name_snapshot").notNull(),
    priceSnapshot: numeric("price_snapshot", { precision: 10, scale: 2 }).notNull(),
    quantity: integer("quantity").notNull(),
    variantId: uuid("variant_id").references(() => itemVariants.id, { onDelete: "set null" }),
    // Already included in priceSnapshot; kept for the kitchen, bills and recipes.
    modifiers: jsonb("modifiers").$type<ModifierSnapshot[]>().notNull().default([]),
    taxRate: rate("tax_rate").notNull(),
    note: text("note"),
    ticketId: uuid("ticket_id").references(() => kitchenTickets.id, { onDelete: "set null" }),
    status: text("status", { enum: ["queued", "preparing", "ready", "served", "voided"] })
      .notNull()
      .default("queued"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    readyAt: timestamp("ready_at", { withTimezone: true }),
    servedAt: timestamp("served_at", { withTimezone: true }),
    voidReason: text("void_reason"),
    voidTicketId: uuid("void_ticket_id").references(() => kitchenTickets.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("idx_order_items_order").on(t.orderId),
    index("idx_order_items_tenant").on(t.tenantId),
    index("idx_order_items_menu_item").on(t.menuItemId),
    index("idx_order_items_ticket").on(t.ticketId),
    check("order_items_quantity_positive", sql`${t.quantity} > 0`),
  ],
);

// ============ Bills, payments and shifts ============

export type BillSeller = {
  name: string;
  legalName: string | null;
  address: string | null;
  phone: string | null;
  gstin: string | null;
  fssaiNumber: string | null;
  footer: string | null;
};
export type BillLine = { name: string; details: string | null; quantity: number; price: string; amount: string };

/**
 * A finalised bill. It carries everything printed on it, so later edits to the
 * menu or settings never change it. Rows are never edited or deleted: a wrong
 * bill is voided with a credit note number and a new one is issued.
 */
export const bills = pgTable(
  "bills",
  {
    id: id(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    outletId: uuid("outlet_id")
      .notNull()
      .references(() => outlets.id, { onDelete: "no action" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "no action" }),
    billNumber: text("bill_number").notNull(),
    seller: jsonb("seller").$type<BillSeller>().notNull(),
    customerName: text("customer_name"),
    customerPhone: text("customer_phone"),
    customerGstin: text("customer_gstin"),
    lines: jsonb("lines").$type<BillLine[]>().notNull(),
    taxLines: jsonb("tax_lines").$type<TaxLine[]>().notNull(),
    pricesIncludeTax: boolean("prices_include_tax").notNull(),
    subtotal: money("subtotal").notNull(),
    discount: money("discount").notNull(),
    taxable: money("taxable").notNull(),
    tax: money("tax").notNull(),
    roundOff: money("round_off").notNull(),
    total: money("total").notNull(),
    issuedBy: uuid("issued_by").references(() => users.id, { onDelete: "set null" }),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: uuid("voided_by").references(() => users.id, { onDelete: "set null" }),
    voidReason: text("void_reason"),
    creditNoteNumber: text("credit_note_number"),
  },
  (t) => [
    uniqueIndex("bills_tenant_number_unique").on(t.tenantId, t.billNumber),
    uniqueIndex("bills_one_live_per_order").on(t.orderId).where(sql`${t.voidedAt} IS NULL`),
    index("idx_bills_outlet_issued").on(t.outletId, t.issuedAt),
  ],
);

/** One cash drawer session at an outlet. Every payment belongs to the shift that was open. */
export const cashShifts = pgTable(
  "cash_shifts",
  {
    id: id(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    outletId: uuid("outlet_id")
      .notNull()
      .references(() => outlets.id, { onDelete: "no action" }),
    openedBy: uuid("opened_by").references(() => users.id, { onDelete: "set null" }),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    openingCash: money("opening_cash").notNull(),
    closedBy: uuid("closed_by").references(() => users.id, { onDelete: "set null" }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    expectedCash: money("expected_cash"),
    countedCash: money("counted_cash"),
    note: text("note"),
  },
  (t) => [
    uniqueIndex("cash_shifts_one_open_per_outlet").on(t.outletId).where(sql`${t.closedAt} IS NULL`),
    index("idx_cash_shifts_outlet_opened").on(t.outletId, t.openedAt),
  ],
);

/**
 * Money ledger; rows are only ever added.
 * - payment: money received
 * - reversal: a payment that was entered wrongly, so the bill is due again
 * - refund: money given back to the customer, with a credit note
 */
export const payments = pgTable(
  "payments",
  {
    id: id(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    outletId: uuid("outlet_id")
      .notNull()
      .references(() => outlets.id, { onDelete: "no action" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "no action" }),
    // Both null only for payments recorded before bills and shifts existed.
    billId: uuid("bill_id").references(() => bills.id, { onDelete: "no action" }),
    shiftId: uuid("shift_id").references(() => cashShifts.id, { onDelete: "no action" }),
    kind: text("kind", { enum: ["payment", "reversal", "refund"] }).notNull().default("payment"),
    method: text("method", { enum: ["cash", "upi", "card", "other"] }).notNull(),
    amount: money("amount").notNull(),
    // The part of a refund that was tax, for the tax report.
    taxAmount: money("tax_amount").notNull().default("0"),
    originalPaymentId: uuid("original_payment_id").references((): AnyPgColumn => payments.id, {
      onDelete: "no action",
    }),
    reference: text("reference"),
    reason: text("reason"),
    creditNoteNumber: text("credit_note_number"),
    receivedBy: uuid("received_by").references(() => users.id, { onDelete: "set null" }),
    requestKey: text("request_key"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("payments_request_unique").on(t.tenantId, t.requestKey),
    index("idx_payments_order").on(t.orderId),
    index("idx_payments_shift").on(t.shiftId),
    index("idx_payments_outlet_created").on(t.outletId, t.createdAt),
    check("payments_amount_positive", sql`${t.amount} > 0`),
  ],
);

// ============ Materials and stock ============

const tenantId = () =>
  uuid("tenant_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "cascade" });
const outletId = () =>
  uuid("outlet_id")
    .notNull()
    .references(() => outlets.id, { onDelete: "no action" });
const userRef = (name: string) => uuid(name).references(() => users.id, { onDelete: "set null" });

/** Anything bought or stored. Shared by all outlets; how much there is belongs to each outlet. */
export const materials = pgTable(
  "materials",
  {
    id: id(),
    tenantId: tenantId(),
    name: text("name").notNull(),
    code: text("code"),
    category: text("category"),
    // Stock is kept and costed in this unit. Fixed once the material is in use.
    unit: text("unit", { enum: STOCK_UNITS }).notNull(),
    storagePlace: text("storage_place"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("materials_tenant_name_unique").on(t.tenantId, sql`lower(${t.name})`),
    uniqueIndex("materials_tenant_code_unique").on(t.tenantId, sql`lower(${t.code})`),
  ],
);
const materialId = () =>
  uuid("material_id")
    .notNull()
    .references(() => materials.id, { onDelete: "no action" });

/** Ways a material is bought, such as "Bag" = 25 kg. */
export const materialUnits = pgTable(
  "material_units",
  {
    id: id(),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** How many of the material's own unit are in one. */
    size: stock("size").notNull(),
  },
  (t) => [
    uniqueIndex("material_units_name_unique").on(t.materialId, sql`lower(${t.name})`),
    check("material_units_size_positive", sql`${t.size} > 0`),
  ],
);

export const outletMaterialSettings = pgTable(
  "outlet_material_settings",
  {
    outletId: uuid("outlet_id")
      .notNull()
      .references(() => outlets.id, { onDelete: "cascade" }),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id, { onDelete: "cascade" }),
    minStock: stock("min_stock").notNull().default("0"),
    reorderQuantity: stock("reorder_quantity").notNull().default("0"),
  },
  (t) => [primaryKey({ columns: [t.outletId, t.materialId] })],
);

/**
 * The stock ledger. Rows are only ever added (a database trigger refuses
 * changes), and current stock is their total.
 * - opening: what was there when stock keeping began
 * - purchase, purchase_reversal: goods received, or a receipt entered wrongly
 * - sale: used by an order according to the recipe
 * - waste: thrown away, or cooked and then cancelled
 * - count: difference found by a stock count
 * - cost: no quantity; corrects the value once the real price is known
 */
export const stockMovements = pgTable(
  "stock_movements",
  {
    id: id(),
    // Creation times can be equal, so this gives the true order.
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    tenantId: tenantId(),
    outletId: outletId(),
    materialId: materialId(),
    kind: text("kind", {
      enum: ["opening", "purchase", "purchase_reversal", "sale", "waste", "count", "cost"],
    }).notNull(),
    // Both signed: plus comes in, minus goes out.
    quantity: stock("quantity").notNull(),
    value: stock("value").notNull(),
    reason: text("reason", { enum: WASTE_REASONS }),
    note: text("note"),
    // What caused it. Unique, so one cause can never be counted twice.
    sourceKey: text("source_key").notNull(),
    // The receipt, stock count or waste entry it belongs to.
    sourceId: uuid("source_id"),
    orderItemId: uuid("order_item_id").references(() => orderItems.id, { onDelete: "set null" }),
    createdBy: userRef("created_by"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("stock_movements_source_unique").on(t.materialId, t.sourceKey),
    index("idx_stock_movements_level").on(t.outletId, t.materialId, t.seq),
    index("idx_stock_movements_outlet_created").on(t.outletId, t.createdAt),
    index("idx_stock_movements_source").on(t.sourceId),
    index("idx_stock_movements_order_item").on(t.orderItemId),
  ],
);

/** Totals of the ledger, updated in the same transaction. Can be rebuilt from it at any time. */
export const stockBalances = pgTable(
  "stock_balances",
  {
    outletId: uuid("outlet_id")
      .notNull()
      .references(() => outlets.id, { onDelete: "cascade" }),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id, { onDelete: "cascade" }),
    quantity: stock("quantity").notNull().default("0"),
    value: stock("value").notNull().default("0"),
    // Weighted average, remembered for when stock is zero or below.
    unitCost: numeric("unit_cost", { precision: 18, scale: 8 }).notNull().default("0"),
  },
  (t) => [primaryKey({ columns: [t.outletId, t.materialId] })],
);

/** What one serving of a dish, size or add-on uses. A dish with sizes has a recipe for each size instead. */
export const recipeLines = pgTable(
  "recipe_lines",
  {
    id: id(),
    tenantId: tenantId(),
    menuItemId: uuid("menu_item_id").references(() => menuItems.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id").references(() => itemVariants.id, { onDelete: "cascade" }),
    modifierId: uuid("modifier_id").references(() => modifiers.id, { onDelete: "cascade" }),
    materialId: materialId(),
    // As typed, e.g. 150 g of a material kept in kg.
    quantity: quantity("quantity").notNull(),
    unit: text("unit", { enum: STOCK_UNITS }).notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    uniqueIndex("recipe_lines_item_material_unique").on(t.menuItemId, t.materialId),
    uniqueIndex("recipe_lines_variant_material_unique").on(t.variantId, t.materialId),
    uniqueIndex("recipe_lines_modifier_material_unique").on(t.modifierId, t.materialId),
    index("idx_recipe_lines_tenant").on(t.tenantId),
    check("recipe_lines_one_target", sql`num_nonnulls(${t.menuItemId}, ${t.variantId}, ${t.modifierId}) = 1`),
    check("recipe_lines_quantity_positive", sql`${t.quantity} > 0`),
  ],
);

// ============ Suppliers and purchases ============

export const suppliers = pgTable(
  "suppliers",
  {
    id: id(),
    tenantId: tenantId(),
    name: text("name").notNull(),
    contactName: text("contact_name"),
    phone: text("phone"),
    email: text("email"),
    address: text("address"),
    gstin: text("gstin"),
    // Days allowed to pay; 0 means on delivery.
    paymentDays: integer("payment_days").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("suppliers_tenant_name_unique").on(t.tenantId, sql`lower(${t.name})`)],
);

/** What a supplier sells and the latest price, set by hand or by receiving goods. */
export const supplierMaterials = pgTable(
  "supplier_materials",
  {
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "cascade" }),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id, { onDelete: "cascade" }),
    unit: text("unit").notNull(),
    unitSize: stock("unit_size").notNull(),
    price: money("price").notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.supplierId, t.materialId] })],
);

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: id(),
    tenantId: tenantId(),
    outletId: outletId(),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "no action" }),
    number: text("number").notNull(),
    status: text("status", {
      enum: ["draft", "approved", "sent", "partly_received", "received", "cancelled"],
    })
      .notNull()
      .default("draft"),
    expectedOn: date("expected_on"),
    note: text("note"),
    total: money("total").notNull(),
    createdBy: userRef("created_by"),
    approvedBy: userRef("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    // Why it was cancelled, or closed before everything arrived.
    closeReason: text("close_reason"),
    requestKey: text("request_key"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("purchase_orders_number_unique").on(t.tenantId, t.number),
    uniqueIndex("purchase_orders_request_unique").on(t.tenantId, t.requestKey),
    index("idx_purchase_orders_outlet_created").on(t.outletId, t.createdAt),
    index("idx_purchase_orders_supplier").on(t.supplierId),
  ],
);

export const purchaseOrderLines = pgTable(
  "purchase_order_lines",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: "cascade" }),
    materialId: materialId(),
    // The pack and its size are copied, so changing a pack later never changes an order.
    unit: text("unit").notNull(),
    unitSize: stock("unit_size").notNull(),
    quantity: quantity("quantity").notNull(),
    price: money("price").notNull(),
    receivedQuantity: quantity("received_quantity").notNull().default("0"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    uniqueIndex("purchase_order_lines_material_unique").on(t.orderId, t.materialId),
    check("purchase_order_lines_quantity_positive", sql`${t.quantity} > 0`),
  ],
);

/** Goods that arrived, for a purchase order or bought directly. Never edited: a mistake is undone as a whole. */
export const goodsReceipts = pgTable(
  "goods_receipts",
  {
    id: id(),
    tenantId: tenantId(),
    outletId: outletId(),
    // Empty for buying at the market without a known supplier.
    supplierId: uuid("supplier_id").references(() => suppliers.id, { onDelete: "no action" }),
    purchaseOrderId: uuid("purchase_order_id").references(() => purchaseOrders.id, { onDelete: "no action" }),
    number: text("number").notNull(),
    supplierBillNumber: text("supplier_bill_number"),
    note: text("note"),
    total: money("total").notNull(),
    receivedBy: userRef("received_by"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    reversedBy: userRef("reversed_by"),
    reverseReason: text("reverse_reason"),
    requestKey: text("request_key"),
  },
  (t) => [
    uniqueIndex("goods_receipts_number_unique").on(t.tenantId, t.number),
    uniqueIndex("goods_receipts_request_unique").on(t.tenantId, t.requestKey),
    index("idx_goods_receipts_outlet_received").on(t.outletId, t.receivedAt),
    index("idx_goods_receipts_supplier").on(t.supplierId),
    index("idx_goods_receipts_order").on(t.purchaseOrderId),
  ],
);

export const goodsReceiptLines = pgTable(
  "goods_receipt_lines",
  {
    id: id(),
    receiptId: uuid("receipt_id")
      .notNull()
      .references(() => goodsReceipts.id, { onDelete: "cascade" }),
    materialId: materialId(),
    unit: text("unit").notNull(),
    unitSize: stock("unit_size").notNull(),
    // Accepted into stock. Rejected goods are only noted and never paid for.
    quantity: quantity("quantity").notNull(),
    rejectedQuantity: quantity("rejected_quantity").notNull().default("0"),
    price: money("price").notNull(),
    amount: money("amount").notNull(),
    batch: text("batch"),
    expiresOn: date("expires_on"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    index("idx_goods_receipt_lines_receipt").on(t.receiptId),
    index("idx_goods_receipt_lines_material").on(t.materialId),
  ],
);

// ============ Stock counts ============

export const stockCounts = pgTable(
  "stock_counts",
  {
    id: id(),
    tenantId: tenantId(),
    outletId: outletId(),
    status: text("status", { enum: ["waiting", "approved", "rejected"] }).notNull().default("waiting"),
    note: text("note"),
    countedBy: userRef("counted_by"),
    decidedBy: userRef("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    // Two waiting counts could both correct the same difference.
    uniqueIndex("stock_counts_one_waiting").on(t.outletId).where(sql`${t.status} = 'waiting'`),
    index("idx_stock_counts_outlet_created").on(t.outletId, t.createdAt),
  ],
);

export const stockCountLines = pgTable(
  "stock_count_lines",
  {
    countId: uuid("count_id")
      .notNull()
      .references(() => stockCounts.id, { onDelete: "cascade" }),
    materialId: materialId(),
    // What the ledger said at the moment of counting, so later sales do not spoil the comparison.
    expected: stock("expected").notNull(),
    counted: stock("counted").notNull(),
    unitCost: numeric("unit_cost", { precision: 18, scale: 8 }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.countId, t.materialId] })],
);

// ============ Login safety ============

/** One-time links sent by email. Only a hash is stored. */
export const userTokens = pgTable(
  "user_tokens",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["verify_email", "reset_password"] }).notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("idx_user_tokens_user").on(t.userId, t.kind)],
);

/** How often something was tried from one address or for one account. */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  hits: integer("hits").notNull(),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});

// ============ Selling the platform ============

/** Who sells the platform, and its rules. Exactly one row. */
export const platformSettings = pgTable(
  "platform_settings",
  {
    id: integer("id").primaryKey().default(1),
    productName: text("product_name").notNull().default("res-m"),
    legalName: text("legal_name"),
    address: text("address"),
    // Without a GSTIN no GST is charged and the paper is called "Invoice".
    gstin: text("gstin"),
    stateCode: text("state_code"),
    sacCode: text("sac_code").notNull().default("998314"),
    gstRate: rate("gst_rate").notNull().default("0.18"),
    invoicePrefix: text("invoice_prefix").notNull().default("SUB"),
    supportEmail: text("support_email"),
    supportPhone: text("support_phone"),
    bankDetails: text("bank_details"),
    trialDays: integer("trial_days").notNull().default(14),
    graceDays: integer("grace_days").notNull().default(7),
    updatedAt: updatedAt(),
  },
  (t) => [check("platform_settings_one_row", sql`${t.id} = 1`)],
);

export const plans = pgTable("plans", {
  id: id(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  // Before GST. Empty means the price is agreed with each restaurant.
  monthlyPrice: money("monthly_price"),
  yearlyPrice: money("yearly_price"),
  // Empty means no limit.
  maxOutlets: integer("max_outlets"),
  maxStaff: integer("max_staff"),
  maxOrders: integer("max_orders"),
  modules: jsonb("modules").$type<(typeof MODULES)[number][]>().notNull().default([]),
  // Higher is bigger. Moving up happens at once, moving down at the end of the paid period.
  rank: integer("rank").notNull().default(0),
  // Hidden plans stay valid for restaurants already on them.
  isPublic: boolean("is_public").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * What each restaurant bought. There is deliberately no "status" column: trial,
 * overdue and read-only all follow from these dates, so an unpaid account is
 * limited on time even when no background job runs.
 */
export const subscriptions = pgTable("subscriptions", {
  tenantId: uuid("tenant_id")
    .primaryKey()
    .references(() => tenants.id, { onDelete: "cascade" }),
  planId: uuid("plan_id")
    .notNull()
    .references(() => plans.id),
  interval: text("interval", { enum: ["monthly", "yearly"] }).notNull().default("monthly"),
  // Both are the first day no longer covered.
  trialEndsOn: date("trial_ends_on").notNull(),
  paidUntil: date("paid_until"),
  // Day of the month it renews on, so 31 January is followed by 28 February and then 31 March.
  anchorDay: integer("anchor_day"),
  // Given by us without payment; never runs out.
  isFree: boolean("is_free").notNull().default(false),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  // Agreed price for the current plan, before GST, instead of the list price.
  customPrice: money("custom_price"),
  nextPlanId: uuid("next_plan_id").references(() => plans.id),
  nextInterval: text("next_interval", { enum: ["monthly", "yearly"] }),
  billingName: text("billing_name"),
  billingEmail: text("billing_email"),
  billingAddress: text("billing_address"),
  billingGstin: text("billing_gstin"),
  billingState: text("billing_state"),
  // Permission to charge again without asking. The card itself stays with the payment company.
  autopayCustomer: text("autopay_customer"),
  autopayToken: text("autopay_token"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export type InvoiceParty = {
  name: string;
  address: string | null;
  gstin: string | null;
  stateCode: string | null;
  email: string | null;
};

/** A demand for payment, which becomes a numbered invoice once it is paid. */
export const subscriptionInvoices = pgTable(
  "subscription_invoices",
  {
    id: id(),
    // Kept when a restaurant is removed by hand: these are our own tax papers.
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id),
    planName: text("plan_name").notNull(),
    kind: text("kind", { enum: ["first", "renewal", "upgrade"] }).notNull(),
    interval: text("interval", { enum: ["monthly", "yearly"] }).notNull(),
    status: text("status", { enum: ["open", "paid", "void", "refunded"] }).notNull().default("open"),
    price: money("price").notNull(),
    // Unused days of the old plan, taken off an upgrade.
    credit: money("credit").notNull().default("0"),
    taxable: money("taxable").notNull(),
    cgst: money("cgst").notNull().default("0"),
    sgst: money("sgst").notNull().default("0"),
    igst: money("igst").notNull().default("0"),
    total: money("total").notNull(),
    gstRate: rate("gst_rate").notNull(),
    sacCode: text("sac_code").notNull(),
    seller: jsonb("seller").$type<InvoiceParty>().notNull(),
    buyer: jsonb("buyer").$type<InvoiceParty>().notNull(),
    dueOn: date("due_on").notNull(),
    // Set when it is paid, because only then is it known which days it covers.
    number: text("number").unique(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    periodStart: date("period_start"),
    periodEnd: date("period_end"),
    method: text("method", { enum: ["razorpay", "bank", "upi", "cheque", "cash", "test"] }),
    reference: text("reference"),
    recordedBy: uuid("recorded_by").references(() => users.id, { onDelete: "set null" }),
    providerOrderId: text("provider_order_id").unique(),
    providerPaymentId: text("provider_payment_id").unique(),
    creditNoteNumber: text("credit_note_number").unique(),
    refundedAt: timestamp("refunded_at", { withTimezone: true }),
    refundReason: text("refund_reason"),
    // Automatic payment: each try is announced to the bank first and charged later.
    attempts: integer("attempts").notNull().default(0),
    chargeAfter: timestamp("charge_after", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("subscription_invoices_one_open").on(t.tenantId).where(sql`${t.status} = 'open'`),
    index("idx_subscription_invoices_tenant").on(t.tenantId, t.createdAt),
    index("idx_subscription_invoices_status").on(t.status, t.dueOn),
  ],
);

/** Gap-free numbers for our own invoices and credit notes, per financial year. */
export const platformCounters = pgTable(
  "platform_counters",
  {
    kind: text("kind", { enum: ["invoice", "credit"] }).notNull(),
    period: text("period").notNull(),
    lastNumber: integer("last_number").notNull(),
  },
  (t) => [primaryKey({ columns: [t.kind, t.period] })],
);

/** Switches a module on or off for one restaurant, whatever its plan says. */
export const tenantFeatures = pgTable(
  "tenant_features",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    module: text("module", { enum: MODULES }).notNull(),
    enabled: boolean("enabled").notNull(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.module] })],
);

export const tenantDocuments = pgTable(
  "tenant_documents",
  {
    id: id(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: DOCUMENT_KINDS }).notNull(),
    number: text("number").notNull(),
    expiresOn: date("expires_on"),
    fileKey: text("file_key").notNull(),
    fileType: text("file_type").notNull(),
    status: text("status", { enum: ["waiting", "accepted", "refused"] }).notNull().default("waiting"),
    note: text("note"),
    checkedBy: uuid("checked_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("tenant_documents_kind_unique").on(t.tenantId, t.kind)],
);

export const supportTickets = pgTable(
  "support_tickets",
  {
    id: id(),
    number: integer("number").generatedAlwaysAsIdentity().notNull().unique(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    openedBy: uuid("opened_by").references(() => users.id, { onDelete: "set null" }),
    subject: text("subject").notNull(),
    priority: text("priority", { enum: ["low", "normal", "urgent"] }).notNull().default("normal"),
    // Whose turn it is to answer.
    status: text("status", { enum: ["waiting_us", "waiting_them", "closed"] }).notNull().default("waiting_us"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("idx_support_tickets_status").on(t.status, t.updatedAt), index("idx_support_tickets_tenant").on(t.tenantId)],
);

export const supportMessages = pgTable(
  "support_messages",
  {
    id: id(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => supportTickets.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    fromPlatform: boolean("from_platform").notNull(),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("idx_support_messages_ticket").on(t.ticketId, t.createdAt)],
);

/** A platform colleague looking into a restaurant: read-only, with a reason and an end. */
export const supportSessions = pgTable(
  "support_sessions",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("idx_support_sessions_user").on(t.userId, t.tenantId, t.expiresAt)],
);

export const announcements = pgTable("announcements", {
  id: id(),
  message: text("message").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull().defaultNow(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

/** Someone who asked for a demo on the website. */
export const leads = pgTable(
  "leads",
  {
    id: id(),
    name: text("name").notNull(),
    restaurant: text("restaurant").notNull(),
    phone: text("phone").notNull(),
    email: text("email"),
    city: text("city"),
    message: text("message"),
    status: text("status", { enum: ["new", "contacted", "won", "lost"] }).notNull().default("new"),
    note: text("note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("idx_leads_status").on(t.status, t.createdAt)],
);

/** What platform staff did, with the values before and after. */
export const platformAudit = pgTable(
  "platform_audit",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    summary: text("summary").notNull(),
    before: jsonb("before"),
    after: jsonb("after"),
    createdAt: createdAt(),
  },
  (t) => [index("idx_platform_audit_created").on(t.createdAt), index("idx_platform_audit_tenant").on(t.tenantId, t.createdAt)],
);

// ============ Running the platform ============

/** Mail waits here until it is sent, so a mail server that is down loses nothing. */
export const emails = pgTable(
  "emails",
  {
    id: id(),
    to: text("to").notNull(),
    subject: text("subject").notNull(),
    // Emptied after sending, because it may hold a login link.
    body: text("body").notNull(),
    // Stops the same reminder from going out twice.
    onceKey: text("once_key").unique(),
    status: text("status", { enum: ["waiting", "sent", "failed"] }).notNull().default("waiting"),
    attempts: integer("attempts").notNull().default(0),
    sendAfter: timestamp("send_after", { withTimezone: true }).notNull().defaultNow(),
    lastError: text("last_error"),
    createdAt: createdAt(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [index("idx_emails_waiting").on(t.status, t.sendAfter)],
);

/** Messages from the payment company, so each is handled once and failures can be seen. */
export const webhookEvents = pgTable("webhook_events", {
  eventId: text("event_id").primaryKey(),
  type: text("type").notNull(),
  handledAt: timestamp("handled_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: createdAt(),
});

/** Server errors, counted once per kind of error. */
export const errorLog = pgTable("error_log", {
  fingerprint: text("fingerprint").primaryKey(),
  message: text("message").notNull(),
  route: text("route").notNull(),
  hits: integer("hits").notNull().default(1),
  firstAt: timestamp("first_at", { withTimezone: true }).notNull().defaultNow(),
  lastAt: timestamp("last_at", { withTimezone: true }).notNull().defaultNow(),
});

export const jobRuns = pgTable("job_runs", {
  name: text("name").primaryKey(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  lastError: text("last_error"),
});
