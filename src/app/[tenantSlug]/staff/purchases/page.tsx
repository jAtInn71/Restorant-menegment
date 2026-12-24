import Link from "next/link";
import { PurchaseOrderTable, ReceiptTable } from "@/app/[tenantSlug]/staff/purchases/purchase-tables";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { getPurchaseOrders, getReceipts } from "@/db/queries/purchases";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/tenant-context";

export default async function PurchasesPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, role, outlet } = await requirePermission(tenantSlug, "viewStock");
  const [orders, receipts] = await Promise.all([getPurchaseOrders(outlet.id), getReceipts(outlet.id)]);
  const base = `/${tenantSlug}/staff/purchases`;
  const tables = { base, currency: tenant.currency, timeZone: tenant.timezone };
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Purchases"
        description={outlet.name}
        actions={
          can(role, "manageStock") && (
            <>
              <Link href={`${base}/buy`} className={buttonVariants("outline", "sm")}>
                Bought directly
              </Link>
              <Link href={`${base}/new`} className={buttonVariants("primary", "sm")}>
                New order
              </Link>
            </>
          )
        }
      />
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-slate-900">Purchase orders</h2>
        <PurchaseOrderTable rows={orders} {...tables} />
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-slate-900">Goods received</h2>
        <ReceiptTable rows={receipts} {...tables} />
      </section>
    </div>
  );
}
