import { apiBills, apiMenu, apiOrders, apiStock, findApiKey } from "@/db/queries/api";
import { getOutlets } from "@/db/queries/outlets";
import { withinLimit } from "@/db/queries/rate-limit";
import { getAccount } from "@/db/queries/subscriptions";
import { businessDate } from "@/db/tx";
import { clientIp } from "@/lib/client-ip";
import { isDay } from "@/lib/day";

const RESOURCES = ["outlets", "menu", "orders", "bills", "stock"];
const PER_MINUTE = 60;

const answer = (status: number, body: object, headers = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

/** Read-only access for other programs of a restaurant. The key says which restaurant; nothing in the address can. */
export async function GET(request: Request, { params }: { params: Promise<{ resource: string }> }) {
  const { resource } = await params;
  const token = /^Bearer (resm_[\w-]{43})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  const found = token ? await findApiKey(token) : null;
  if (!found) {
    // Only wrong keys are counted here, so one bad program never blocks a good one behind the same address.
    if (!(await withinLimit(`api-wrong:${clientIp(request.headers)}`, 30, 5))) return answer(429, { error: "Too many wrong keys" }, { "Retry-After": "300" });
    return answer(401, { error: "Send a valid key: Authorization: Bearer resm_..." }, { "WWW-Authenticate": "Bearer" });
  }
  const { tenant, key } = found;
  if (!(await withinLimit(`api:${key.id}`, PER_MINUTE, 1))) {
    return answer(429, { error: `At most ${PER_MINUTE} requests a minute` }, { "Retry-After": "60" });
  }
  if (!RESOURCES.includes(resource)) return answer(404, { error: `Choose one of: ${RESOURCES.join(", ")}` });

  const query = new URL(request.url).searchParams;
  const outlets = await getOutlets(tenant.id, { onlyActive: true });
  if (resource === "outlets") return answer(200, { data: outlets.map(({ id, name, address }) => ({ id, name, address })) });
  if (resource === "menu") return answer(200, { currency: tenant.currency, pricesIncludeTax: tenant.pricesIncludeTax, data: await apiMenu(tenant.id) });

  const wanted = query.get("outlet");
  const outlet = wanted ? outlets.find((o) => o.id === wanted) : outlets.length === 1 ? outlets[0] : undefined;
  if (!outlet) return answer(400, { error: wanted ? "This outlet was not found" : "Add ?outlet= with an id from /api/v1/outlets" });
  if (resource === "stock") {
    if (!(await getAccount(tenant.id)).modules.includes("materials")) return answer(403, { error: "Materials are not part of this plan" });
    return answer(200, { outlet: outlet.id, currency: tenant.currency, data: await apiStock(tenant.id, outlet.id) });
  }
  const day = query.get("day") ?? businessDate(tenant.timezone);
  if (!isDay(day)) return answer(400, { error: "Write the day as 2026-12-31" });
  const read = resource === "orders" ? apiOrders : apiBills;
  return answer(200, { outlet: outlet.id, day, currency: tenant.currency, data: await read(outlet.id, tenant.timezone, day) });
}
