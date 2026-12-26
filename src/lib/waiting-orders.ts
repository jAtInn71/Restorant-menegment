import type { StaffOrderInput } from "@/app/[tenantSlug]/staff/actions";
import type { toOrderLines } from "@/lib/cart";

// Orders of the staff that could not be sent, kept in the browser until they
// can. Each has a key that the server knows, so sending one twice counts once.

export type OrderTarget = {
  tenantSlug: string;
  outletId: string;
  /** What people see, e.g. "Table 4". */
  label: string;
  order: { orderType: StaffOrderInput["orderType"]; tableId?: string } | { orderId: string };
};
export type WaitingOrder = OrderTarget & {
  key: string;
  savedAt: number;
  guest: Pick<StaffOrderInput, "guestCount" | "guestName" | "guestPhone" | "areaId" | "address">;
  lines: ReturnType<typeof toOrderLines>;
  summary: string;
  /** The server refused it. A person must decide what happens. */
  problem?: string;
};

const storageKey = (tenantSlug: string) => `waiting-orders:${tenantSlug}`;
const CHANGED = "waiting-orders";

export const readRaw = (tenantSlug: string) => localStorage.getItem(storageKey(tenantSlug)) ?? "[]";
export function parseOrders(raw: string): WaitingOrder[] {
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

/** Always changes what is stored right now, because another tab may have changed it too. */
function change(tenantSlug: string, update: (orders: WaitingOrder[]) => WaitingOrder[]) {
  try {
    localStorage.setItem(storageKey(tenantSlug), JSON.stringify(update(parseOrders(readRaw(tenantSlug)))));
  } catch {
    // Storage is full or switched off.
    return false;
  }
  window.dispatchEvent(new Event(CHANGED));
  return true;
}

export const keepOrder = (order: Omit<WaitingOrder, "savedAt">) =>
  change(order.tenantSlug, (orders) => [...orders.filter((o) => o.key !== order.key), { ...order, savedAt: Date.now() }]);
export const dropOrder = (tenantSlug: string, key: string) => change(tenantSlug, (orders) => orders.filter((o) => o.key !== key));
export const markOrder = (tenantSlug: string, key: string, problem?: string) =>
  change(tenantSlug, (orders) => orders.map((o) => (o.key === key ? { ...o, problem } : o)));

export function onOrdersChanged(callback: () => void) {
  window.addEventListener(CHANGED, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(CHANGED, callback);
    window.removeEventListener("storage", callback);
  };
}

let sending = false;
/** Sends what waits, oldest first. Says whether anything arrived and what stands in the way. */
export async function sendWaiting(tenantSlug: string): Promise<{ sent: number; stopped?: "offline" | "login" }> {
  if (sending) return { sent: 0 };
  sending = true;
  let sent = 0;
  try {
    for (const order of parseOrders(readRaw(tenantSlug)).filter((o) => !o.problem)) {
      let response: Response;
      try {
        response = await fetch(`/${tenantSlug}/staff/offline/orders`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(order),
          // A redirect means that nobody is logged in here any more.
          redirect: "manual",
          signal: AbortSignal.timeout(20_000),
        });
      } catch {
        return { sent, stopped: "offline" };
      }
      if (response.type === "opaqueredirect") return { sent, stopped: "login" };
      if (response.ok) {
        dropOrder(tenantSlug, order.key);
        sent++;
      } else if (response.status === 422) {
        markOrder(tenantSlug, order.key, ((await response.json()) as { error: string }).error);
      } else {
        // The server is there but has trouble. The order stays and is tried again later.
        return { sent, stopped: "offline" };
      }
    }
    return { sent };
  } finally {
    sending = false;
  }
}
