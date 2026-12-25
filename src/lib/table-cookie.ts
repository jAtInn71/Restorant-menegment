import { cookies } from "next/headers";
import { getTableByToken } from "@/db/queries/tables";

/** Long enough for a long dinner, short enough not to order for that table from home the next day. */
const HOURS = 4;
const name = (tenantId: string) => `at_table_${tenantId}`;

export async function rememberTable(tenant: { id: string; slug: string }, token: string) {
  (await cookies()).set(name(tenant.id), token, {
    path: `/${tenant.slug}`,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: HOURS * 3600,
  });
}

export async function forgetTable(tenant: { id: string; slug: string }) {
  (await cookies()).delete({ name: name(tenant.id), path: `/${tenant.slug}` });
}

/** The table this guest sits at, if they scanned its code. */
export async function currentTable(tenantId: string) {
  return getTableByToken(tenantId, (await cookies()).get(name(tenantId))?.value);
}
