"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { dropOrder, markOrder, onOrdersChanged, parseOrders, readRaw, sendWaiting } from "@/lib/waiting-orders";

const TRY_EVERY_MS = 20_000;
const SAVE_PAGE_EVERY_MS = 30 * 60_000;
const onConnection = (callback: () => void) => {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
};

/** Shows and sends orders that were taken without a connection, and keeps the offline order screen on this device. */
export function WaitingOrders({ tenantSlug, outletId }: { tenantSlug: string; outletId: string }) {
  const router = useRouter();
  const raw = useSyncExternalStore(onOrdersChanged, () => readRaw(tenantSlug), () => "[]");
  const online = useSyncExternalStore(onConnection, () => navigator.onLine, () => true);
  const [needsLogin, setNeedsLogin] = useState(false);
  const orders = parseOrders(raw);
  const open = orders.some((o) => !o.problem);

  const send = useCallback(async () => {
    const { sent, stopped } = await sendWaiting(tenantSlug);
    setNeedsLogin(stopped === "login");
    if (sent > 0) router.refresh();
  }, [tenantSlug, router]);

  useEffect(() => {
    if (!open) return;
    const first = setTimeout(send);
    const timer = setInterval(send, TRY_EVERY_MS);
    window.addEventListener("online", send);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener("online", send);
    };
  }, [open, send]);

  useEffect(() => {
    // Browsers allow this only over https or on the computer itself. While developing, old files would get in the way.
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const save = async () => {
      const registration = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
      await navigator.serviceWorker.ready;
      registration.active?.postMessage({ type: "save", tenantSlug });
    };
    const run = () => void save().catch(() => {});
    run();
    const timer = setInterval(run, SAVE_PAGE_EVERY_MS);
    return () => clearInterval(timer);
    // The page holds one outlet's tables, so another outlet needs it saved again.
  }, [tenantSlug, outletId]);

  if (online && orders.length === 0) return null;
  return (
    <div role="status" className="mb-6 flex flex-col gap-3 rounded-[var(--radius-md)] bg-amber-50 p-4 text-sm text-amber-900 print:hidden">
      {!online && (
        <p>
          <strong>No connection.</strong> You can still{" "}
          <a href={`/${tenantSlug}/staff/offline`} className="font-medium underline">
            take orders
          </a>
          . Bills and payments must wait.
        </p>
      )}
      {orders.length > 0 && (
        <>
          <p className="font-medium">
            {orders.length === 1 ? "1 order waits" : `${orders.length} orders wait`} on this device. The kitchen has not seen{" "}
            {orders.length === 1 ? "it" : "them"} yet.
          </p>
          {needsLogin && (
            <p>
              <a href={`/login?callbackUrl=/${tenantSlug}/staff`} className="font-medium underline">
                Log in again
              </a>{" "}
              to send them. They stay on this device.
            </p>
          )}
          <ul className="flex flex-col gap-3">
            {orders.map((o) => (
              <li key={o.key} className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-200 pt-3">
                <div className="min-w-0">
                  <p className="font-medium">
                    {o.label}, {new Date(o.savedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                  </p>
                  <p>{o.summary}</p>
                  {o.problem && <p className="font-medium text-red-700">{o.problem}</p>}
                </div>
                <div className="flex gap-2">
                  {o.problem && (
                    <Button type="button" variant="outline" size="sm" onClick={() => markOrder(tenantSlug, o.key)}>
                      Try again
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => window.confirm(`Delete this order (${o.label}: ${o.summary})? It cannot be brought back.`) && dropOrder(tenantSlug, o.key)}
                  >
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
