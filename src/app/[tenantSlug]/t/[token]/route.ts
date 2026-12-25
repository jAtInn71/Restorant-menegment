import { redirect } from "next/navigation";
import { getTableByToken } from "@/db/queries/tables";
import { rememberTable } from "@/lib/table-cookie";
import { getTenantBySlug } from "@/lib/tenant-context";

/** Where the QR code on a table leads: remembers the table and opens the menu. */
export async function GET(_request: Request, { params }: { params: Promise<{ tenantSlug: string; token: string }> }) {
  const { tenantSlug, token } = await params;
  const tenant = await getTenantBySlug(tenantSlug);
  if (!tenant) return new Response("This restaurant was not found", { status: 404 });
  const found = await getTableByToken(tenant.id, token);
  if (!found) {
    return new Response("This QR code does not work any more. Please ask the staff for the new one.", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  await rememberTable(tenant, token);
  redirect(`/${tenantSlug}/menu`);
}
