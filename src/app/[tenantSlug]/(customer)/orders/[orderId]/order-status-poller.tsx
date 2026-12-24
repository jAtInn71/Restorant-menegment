"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Renders nothing — periodically refetches the Server Component so order status stays live. */
export function OrderStatusPoller({ intervalMs = 8000 }: { intervalMs?: number }) {
  const router = useRouter();

  useEffect(() => {
    const id = setInterval(() => router.refresh(), intervalMs);
    return () => clearInterval(id);
  }, [router, intervalMs]);

  return null;
}
