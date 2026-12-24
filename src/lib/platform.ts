/** Parts of the product a plan can include. Everything else is in every plan. */
export const MODULES = ["materials"] as const;
export type Module = (typeof MODULES)[number];
export const MODULE_LABELS: Record<Module, string> = {
  materials: "Materials: stock, purchases, recipes and waste",
};

export const DOCUMENT_KINDS = ["gst", "fssai", "pan"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
export const DOCUMENT_LABELS: Record<DocumentKind, string> = {
  gst: "GST certificate",
  fssai: "FSSAI licence",
  pan: "PAN card",
};

export const PLATFORM_ROLES = ["admin", "support", "finance", "sales"] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];
export const PLATFORM_ROLE_LABELS: Record<PlatformRole, string> = {
  admin: "Super admin",
  support: "Support",
  finance: "Finance",
  sales: "Sales",
};

const GRANTS = {
  /** Restaurants, their plan, usage and history. */
  view: ["admin", "support", "finance", "sales"],
  /** Approve, suspend, close; platform staff, settings and announcements. */
  manage: ["admin"],
  /** Plans, prices, invoices, payments and refunds. */
  billing: ["admin", "finance"],
  /** Demo requests, longer trials and checking papers. */
  sell: ["admin", "sales"],
  /** Tickets, looking into a restaurant, and helping people log in. */
  support: ["admin", "support"],
} satisfies Record<string, PlatformRole[]>;

export type PlatformPermission = keyof typeof GRANTS;

export function platformCan(role: string | null | undefined, permission: PlatformPermission): boolean {
  return (GRANTS[permission] as string[]).includes(role ?? "");
}
