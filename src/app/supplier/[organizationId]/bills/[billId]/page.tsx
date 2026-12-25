import Link from "next/link";
import { notFound } from "next/navigation";
import { BillPaper } from "@/components/supplier-papers";
import { buttonVariants } from "@/components/ui/button";
import { PrintButton } from "@/components/ui/print-button";
import { getBill } from "@/db/queries/supplier-money";
import { requireSupplierAccess } from "@/lib/supplier-context";
import { isUuid } from "@/lib/utils";

export default async function SupplierBillPage({ params }: { params: Promise<{ organizationId: string; billId: string }> }) {
  const { organizationId, billId } = await params;
  const { organization, base } = await requireSupplierAccess(organizationId);
  const found = isUuid(billId) ? await getBill({ organizationId: organization.id }, billId) : null;
  if (!found) notFound();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex gap-2 print:hidden">
        <Link href={`${base}/orders/${found.order.id}`} className={buttonVariants("outline", "sm")}>
          Back to the order
        </Link>
        <PrintButton />
      </div>
      <BillPaper found={found} />
    </div>
  );
}
