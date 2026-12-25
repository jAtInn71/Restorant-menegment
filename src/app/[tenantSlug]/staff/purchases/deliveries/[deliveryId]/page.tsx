import Link from "next/link";
import { notFound } from "next/navigation";
import { DeliveryNote } from "@/components/supplier-papers";
import { buttonVariants } from "@/components/ui/button";
import { PrintButton } from "@/components/ui/print-button";
import { getDelivery } from "@/db/queries/supplier-deliveries";
import { requirePermission } from "@/lib/tenant-context";
import { isUuid } from "@/lib/utils";

export default async function DeliveryPage({ params }: { params: Promise<{ tenantSlug: string; deliveryId: string }> }) {
  const { tenantSlug, deliveryId } = await params;
  const { outlet } = await requirePermission(tenantSlug, "viewStock");
  const found = isUuid(deliveryId) ? await getDelivery({ outletId: outlet.id }, deliveryId) : null;
  if (!found) notFound();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex gap-2 print:hidden">
        <Link href={`/${tenantSlug}/staff/purchases/orders/${found.order.id}`} className={buttonVariants("outline", "sm")}>
          Back to the order
        </Link>
        <PrintButton />
      </div>
      <DeliveryNote found={found} />
    </div>
  );
}
