import Link from "next/link";
import { notFound } from "next/navigation";
import { DeliveryNote } from "@/components/supplier-papers";
import { buttonVariants } from "@/components/ui/button";
import { PrintButton } from "@/components/ui/print-button";
import { getDelivery } from "@/db/queries/supplier-deliveries";
import { requireSupplierAccess } from "@/lib/supplier-context";
import { isUuid } from "@/lib/utils";

export default async function SupplierDeliveryPage({ params }: { params: Promise<{ organizationId: string; deliveryId: string }> }) {
  const { organizationId, deliveryId } = await params;
  const { organization, base } = await requireSupplierAccess(organizationId);
  const found = isUuid(deliveryId) ? await getDelivery({ organizationId: organization.id }, deliveryId) : null;
  if (!found) notFound();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex gap-2 print:hidden">
        <Link href={`${base}/orders/${found.order.id}`} className={buttonVariants("outline", "sm")}>
          Back to the order
        </Link>
        <PrintButton />
      </div>
      <DeliveryNote found={found} />
    </div>
  );
}
