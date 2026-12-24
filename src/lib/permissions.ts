import type { Module } from "@/lib/platform";

export const STAFF_ROLES = ["owner", "manager", "cashier", "waiter", "kitchen", "storekeeper", "accountant"] as const;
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
  /** Bills, payments, shifts and discounts up to the cashier limit. */
  takePayment: ["owner", "manager", "cashier"],
  /** Void items, cancel orders, void bills, reverse and refund payments, any discount. */
  adjust: ["owner", "manager"],
  reports: ["owner", "manager", "accountant"],
  viewStock: ["owner", "manager", "storekeeper", "accountant"],
  /** Materials, suppliers, purchase orders, goods received and stock counts. */
  manageStock: ["owner", "manager", "storekeeper"],
  recordWaste: ["owner", "manager", "storekeeper", "kitchen"],
  /** Approve purchase orders and stock counts; undo receipts and waste entries. */
  approveStock: ["owner", "manager"],
} satisfies Record<string, StaffRole[]>;

export type Permission = keyof typeof GRANTS;

/** Work that belongs to a part of the product not every plan includes. */
const NEEDS_MODULE: Partial<Record<Permission, Module>> = {
  recipes: "materials",
  viewStock: "materials",
  manageStock: "materials",
  recordWaste: "materials",
  approveStock: "materials",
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
  if (role === "accountant") return `/${slug}/staff/report`;
  return `/${slug}/staff`;
}
