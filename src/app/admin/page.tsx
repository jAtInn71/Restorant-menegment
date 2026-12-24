import { listAllTenants } from "@/db/queries/tenants";
import { countAllUsers } from "@/db/queries/users";
import { StatCard } from "@/components/ui/stat-card";
import { PageHeader } from "@/components/ui/page-header";

export default async function AdminDashboardPage() {
  const [tenants, userCount] = await Promise.all([listAllTenants(), countAllUsers()]);
  const activeCount = tenants.filter((t) => t.isActive).length;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Platform dashboard" />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Restaurants" value={tenants.length} />
        <StatCard label="Active restaurants" value={activeCount} />
        <StatCard label="Users" value={userCount} />
      </div>
    </div>
  );
}
