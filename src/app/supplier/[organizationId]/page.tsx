import Link from "next/link";
import { OrderTable } from "@/app/supplier/[organizationId]/order-table";
import { AutoRefresh } from "@/components/auto-refresh";
import { formatPaise } from "@/components/supplier-papers";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { getCustomers } from "@/db/queries/supplier-money";
import { getSupplierOrders } from "@/db/queries/supplier-orders";
import { requireSupplierAccess } from "@/lib/supplier-context";

export default async function SupplierHomePage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organization, base } = await requireSupplierAccess((await params).organizationId);
  const [orders, customers] = await Promise.all([
    getSupplierOrders(organization.id, { open: true }),
    getCustomers(organization.id),
  ]);
  const by = (status: string) => orders.filter((o) => o.order.supplierStatus === status);
  const [waiting, changed, toDeliver] = [by("waiting"), by("changed"), by("accepted")];
  const sum = (field: "due" | "late") => customers.reduce((total, c) => total + Math.max(c.balance[field], 0), 0);
  return (
    <div className="flex flex-col gap-6">
      <AutoRefresh intervalMs={30_000} />
      <PageHeader title="Today" />
      {customers.length === 0 && (
        <EmptyState
          title="No restaurant is connected yet"
          description="Ask the restaurants you sell to for a link. They make it in this app: Suppliers, then your name, then Connect. You can already add your products."
        />
      )}
      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard label="New orders" value={waiting.length} />
        <StatCard label="To deliver" value={toDeliver.length} />
        <StatCard label="Restaurants owe you" value={formatPaise(sum("due"))} />
        <StatCard label="Of that, late" value={formatPaise(sum("late"))} />
      </div>
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-slate-900">Waiting for your answer</h2>
        <OrderTable rows={waiting} base={base} />
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-slate-900">To deliver</h2>
        <OrderTable rows={toDeliver} base={base} />
      </section>
      {changed.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-slate-900">You offered a change</h2>
          <OrderTable rows={changed} base={base} />
        </section>
      )}
      <Link href={`${base}/orders`} className="self-start text-sm font-medium text-accent hover:underline">
        All orders
      </Link>
    </div>
  );
}
