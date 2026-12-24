import { notFound } from "next/navigation";
import { BillReceipt } from "@/components/bill-receipt";
import { getPaymentsForOrder } from "@/db/queries/billing";
import { getOrderById } from "@/db/queries/orders";
import { billDocument, orderSummary } from "@/lib/bill-document";
import { getTenantBySlug } from "@/lib/tenant-context";
import { DownloadBillButton } from "@/app/[tenantSlug]/(customer)/orders/[orderId]/bill/download-bill-button";

export default async function BillPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; orderId: string }>;
}) {
  const { tenantSlug, orderId } = await params;
  const tenant = await getTenantBySlug(tenantSlug);
  if (!tenant) return null;

  const result = await getOrderById(tenant.id, orderId);
  if (!result) notFound();
  const { order, items, bill } = result;
  const document = bill
    ? billDocument(bill, order, (await getPaymentsForOrder(orderId)).map((p) => p.payment), tenant)
    : orderSummary(order, items, tenant);

  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-6">
      <div className="card-shadow rounded-[var(--radius-lg)] border border-slate-200 bg-white p-2">
        <BillReceipt bill={document} />
      </div>
      <DownloadBillButton bill={document} />
    </div>
  );
}
