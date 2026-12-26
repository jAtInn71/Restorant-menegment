import type { Module } from "@/lib/platform";

export const STAFF_ROLES = ["owner", "manager", "cashier", "waiter", "kitchen", "storekeeper", "accountant", "driver"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
export type TenantRole = StaffRole | "customer";

export const ROLE_LABELS: Record<TenantRole, string> = {
  owner: "Owner",
  manager: "Manager",
  cashier: "Cashier",
  waiter: "Waiter",
  kitchen: "Kitchen",
  storekeeper: "Store keeper",
  accountant: "Accountant",
  driver: "Driver",
  customer: "Customer",
};

const GRANTS = {
  /** Restaurant settings, outlets, team and the activity log. */
  administer: ["owner"],
  menu: ["owner", "manager"],
  recipes: ["owner", "manager"],
  tables: ["owner", "manager"],
  takeOrders: ["owner", "manager", "cashier", "waiter"],
  viewKitchen: ["owner", "manager", "kitchen", "waiter"],
  cook: ["owner", "manager", "kitchen"],
  /** Delivery areas and booking rules. */
  delivery: ["owner", "manager"],
  /** Give a delivery to a driver and send it off. */
  dispatch: ["owner", "manager", "cashier"],
  /** The deliveries screen. Drivers see and finish only their own. */
  deliver: ["owner", "manager", "cashier", "driver"],
  /** Table bookings and the waiting list. */
  bookings: ["owner", "manager", "cashier", "waiter"],
  /** Bills, payments, shifts and discounts up to the cashier limit. */
  takePayment: ["owner", "manager", "cashier"],
  /** Void items, cancel orders, void bills, reverse and refund payments, any discount. */
  adjust: ["owner", "manager"],
  reports: ["owner", "manager", "accountant"],
  viewStock: ["owner", "manager", "storekeeper", "accountant"],
  /** Materials, suppliers, purchase orders, goods received and stock counts. */
  manageStock: ["owner", "manager", "storekeeper"],
  recordWaste: ["owner", "manager", "storekeeper", "kitchen"],
  /** Cook prepared materials, such as gravy, for later. */
  makeBatches: ["owner", "manager", "storekeeper", "kitchen"],
  /** Approve purchase orders and stock counts; undo receipts and waste entries. */
  approveStock: ["owner", "manager"],
  /** Clock in and out, and see your own days. */
  clock: [...STAFF_ROLES],
  /** Write down who worked, for the whole outlet. */
  attendance: ["owner", "manager"],
  /** What people earn, advances and paid salaries. */
  payroll: ["owner", "accountant"],
  /** What connected suppliers are owed, and writing down payments to them. */
  paySuppliers: ["owner", "manager", "accountant"],
} satisfies Record<string, StaffRole[]>;

export type Permission = keyof typeof GRANTS;

/** Work that belongs to a part of the product not every plan includes. */
const NEEDS_MODULE: Partial<Record<Permission, Module>> = {
  recipes: "materials",
  viewStock: "materials",
  manageStock: "materials",
  recordWaste: "materials",
  makeBatches: "materials",
  approveStock: "materials",
  paySuppliers: "materials",
};
export const moduleFor = (permission: Permission | null) => (permission ? NEEDS_MODULE[permission] : undefined);

export function can(role: string | null | undefined, permission: Permission): boolean {
  return (GRANTS[permission] as string[]).includes(role ?? "");
}

export function isStaffRole(role: unknown): role is StaffRole {
  return STAFF_ROLES.includes(role as StaffRole);
}

/** These roles reach every outlet; everyone else only the ones they are assigned. */
export function reachesAllOutlets(role: StaffRole) {
  return role === "owner" || role === "accountant";
}

/** The first screen each role needs after logging in. */
export function staffHome(slug: string, role: StaffRole) {
  if (role === "owner") return `/${slug}/owner`;
  if (role === "manager") return `/${slug}/manager`;
  if (role === "kitchen") return `/${slug}/staff/kitchen`;
  if (role === "storekeeper") return `/${slug}/staff/stock`;
  if (role === "driver") return `/${slug}/staff/deliveries`;
  if (role === "accountant") return `/${slug}/staff/report`;
  return `/${slug}/staff`;
}
