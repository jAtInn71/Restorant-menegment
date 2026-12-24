import type { CSSProperties, ReactNode } from "react";
import { notFound } from "next/navigation";
import { getTenantBySlug } from "@/lib/tenant-context";
import { getContrastColor } from "@/lib/utils";

export default async function TenantLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const tenant = await getTenantBySlug(tenantSlug);
  if (!tenant) notFound();

  const accent = tenant.brandColor || "#4f46e5";
  const style = {
    "--tenant-accent": accent,
    "--tenant-accent-foreground": getContrastColor(accent),
  } as CSSProperties;

  return (
    <div style={style} className="flex flex-1 flex-col">
      {children}
    </div>
  );
}
