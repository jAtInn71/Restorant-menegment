"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Renders nothing: refetches the page's data every few seconds so it stays live. */
export function AutoRefresh({ intervalMs = 8000 }: { intervalMs?: number }) {
  const router = useRouter();

  useEffect(() => {
    const id = setInterval(() => router.refresh(), intervalMs);
    return () => clearInterval(id);
  }, [router, intervalMs]);

  return null;
}
