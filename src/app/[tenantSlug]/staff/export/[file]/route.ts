import { buildExport, isExportFile } from "@/db/queries/accounting";
import { daysBetween, isDay } from "@/lib/day";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/tenant-context";

export async function GET(request: Request, { params }: { params: Promise<{ tenantSlug: string; file: string }> }) {
  const { tenantSlug, file } = await params;
  const { tenant, role, outlets } = await requirePermission(tenantSlug, "reports");
  const query = new URL(request.url).searchParams;
  const [from, to] = [query.get("from") ?? "", query.get("to") ?? ""];
  const outlet = outlets.find((o) => o.id === query.get("outlet"));
  if (!isExportFile(file) || !outlet || (file === "salaries.csv" && !can(role, "payroll"))) return new Response("Not found", { status: 404 });
  if (!isDay(from) || !isDay(to) || from > to || daysBetween(from, to) > 366) {
    return new Response("Choose a period of at most one year", { status: 400 });
  }
  const text = await buildExport(file, { outletId: outlet.id, timeZone: tenant.timezone, from, to });
  return new Response(text, {
    headers: {
      "Content-Type": file.endsWith(".xml") ? "application/xml; charset=utf-8" : "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${from}-to-${to}-${file}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
