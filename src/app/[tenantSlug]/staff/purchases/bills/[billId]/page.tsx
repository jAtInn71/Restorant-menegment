import Link from "next/link";
import { notFound } from "next/navigation";
import { BillPaper } from "@/components/supplier-papers";
import { buttonVariants } from "@/components/ui/button";
import { PrintButton } from "@/components/ui/print-button";
import { getBill } from "@/db/queries/supplier-money";
import { requirePermission } from "@/lib/tenant-context";
import { isUuid } from "@/lib/utils";

export default async function SupplierInvoicePage({ params }: { params: Promise<{ tenantSlug: string; billId: string }> }) {
  const { tenantSlug, billId } = await params;
  const { tenant, outlet, outlets } = await requirePermission(tenantSlug, "viewStock");
  const found = isUuid(billId) ? await getBill({ tenantId: tenant.id }, billId) : null;
  // The statement covers all outlets, so any outlet this person works at is fine.
  if (!found || !outlets.some((o) => o.id === found.order.outletId)) notFound();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex gap-2 print:hidden">
        {found.order.outletId === outlet.id && (
          <Link href={`/${tenantSlug}/staff/purchases/orders/${found.order.id}`} className={buttonVariants("outline", "sm")}>
            Back to the order
          </Link>
        )}
        <PrintButton />
      </div>
      <BillPaper found={found} />
    </div>
  );
}
