import { RestaurantDashboard } from "@/components/restaurant-dashboard";
import { requirePermission } from "@/lib/tenant-context";

export default async function ManagerDashboardPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  return <RestaurantDashboard ctx={await requirePermission((await params).tenantSlug, "adjust")} />;
}
