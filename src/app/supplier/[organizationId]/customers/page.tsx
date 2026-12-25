import Link from "next/link";
import { formatPaise } from "@/components/supplier-papers";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getCustomers } from "@/db/queries/supplier-money";
import { formatCurrency } from "@/lib/format";
import { requireSupplierAccess } from "@/lib/supplier-context";

export default async function CustomersPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organization, base } = await requireSupplierAccess((await params).organizationId);
  const customers = await getCustomers(organization.id);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Restaurants" description="Prices, credit and money for each restaurant you deliver to" />
      {customers.length === 0 ? (
        <EmptyState
          title="No restaurant is connected yet"
          description="A restaurant connects you: it opens Suppliers, then your name, then Connect, and sends you the link."
        />
      ) : (
        <DataTable
          rowKey={(c) => c.connection.id}
          rows={customers}
          columns={[
            {
              header: "Restaurant",
              cell: ({ connection, restaurant }) => (
                <Link href={`${base}/customers/${connection.id}`} className="font-medium text-accent hover:underline">
                  {restaurant.name}
                  {connection.status === "ended" && <span className="font-normal text-slate-500"> (ended)</span>}
                </Link>
              ),
            },
            { header: "Owes you", cell: ({ balance }) => formatPaise(balance.due) },
            { header: "Late", cell: ({ balance }) => (balance.late > 0 ? <span className="text-red-700">{formatPaise(balance.late)}</span> : "—") },
            { header: "Not invoiced yet", cell: ({ balance }) => formatPaise(balance.notInvoiced) },
            { header: "Credit limit", cell: ({ connection }) => (connection.creditLimit === null ? "No limit" : formatCurrency(connection.creditLimit)) },
            { header: "Pays within", cell: ({ connection }) => (connection.paymentDays > 0 ? `${connection.paymentDays} days` : "On delivery") },
          ]}
        />
      )}
    </div>
  );
}
