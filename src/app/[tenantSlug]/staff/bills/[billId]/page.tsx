import Link from "next/link";
import { notFound } from "next/navigation";
import { BillReceipt } from "@/components/bill-receipt";
import { buttonVariants } from "@/components/ui/button";
import { PrintButton } from "@/components/ui/print-button";
import { getBill, getPaymentsForOrder } from "@/db/queries/billing";
import { getOrderById } from "@/db/queries/orders";
import { billDocument } from "@/lib/bill-document";
import { requirePermission } from "@/lib/tenant-context";

export default async function PrintBillPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; billId: string }>;
}) {
  const { tenantSlug, billId } = await params;
  const { tenant, outlets } = await requirePermission(tenantSlug, "takeOrders");
  const bill = await getBill(tenant.id, outlets.map((o) => o.id), billId);
  if (!bill) notFound();
  const [found, payments] = await Promise.all([getOrderById(tenant.id, bill.orderId), getPaymentsForOrder(bill.orderId)]);
  if (!found) notFound();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2 print:hidden">
        <PrintButton />
        <Link href={`/${tenantSlug}/staff/orders/${bill.orderId}`} className={buttonVariants("outline", "md")}>
          Back to order
        </Link>
      </div>
      <BillReceipt bill={billDocument(bill, found.order, payments.map((p) => p.payment), tenant)} />
    </div>
  );
}
