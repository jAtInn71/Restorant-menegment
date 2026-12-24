import Link from "next/link";
import { notFound } from "next/navigation";
import { undoReceiptAction } from "@/app/[tenantSlug]/staff/stock-actions";
import { ActionForm } from "@/components/ui/action-form";
import { buttonVariants } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { DetailsPanel } from "@/components/ui/details-panel";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { getReceipt } from "@/db/queries/purchases";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { formatQuantity } from "@/lib/stock";
import { requirePermission } from "@/lib/tenant-context";
import { isUuid } from "@/lib/utils";

export default async function ReceiptPage({ params }: { params: Promise<{ tenantSlug: string; receiptId: string }> }) {
  const { tenantSlug, receiptId } = await params;
  const { tenant, role, outlet } = await requirePermission(tenantSlug, "viewStock");
  const found = isUuid(receiptId) ? await getReceipt(outlet.id, receiptId) : null;
  if (!found) notFound();
  const { receipt, lines } = found;
  const money = (amount: string) => formatCurrency(amount, tenant.currency);
  const base = `/${tenantSlug}/staff/purchases`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Goods received ${receipt.number}`}
        description={`${outlet.name} · ${formatDateTime(receipt.receivedAt, tenant.timezone)}${found.receivedByName ? ` · ${found.receivedByName}` : ""}`}
        actions={
          <Link href={base} className={buttonVariants("outline", "sm")}>
            All purchases
          </Link>
        }
      />
      {receipt.reversedAt && (
        <p className="rounded-[var(--radius-md)] bg-red-50 p-3 text-sm text-red-800">
          Undone on {formatDateTime(receipt.reversedAt, tenant.timezone)}: {receipt.reverseReason}. These goods are not in stock.
        </p>
      )}
      <div className="flex flex-col gap-1 text-sm text-slate-700">
        <p>Supplier: {found.supplier ?? "Market or shop"}</p>
        {receipt.purchaseOrderId && (
          <p>
            Order:{" "}
            <Link href={`${base}/orders/${receipt.purchaseOrderId}`} className="text-accent hover:underline">
              {found.orderNumber}
            </Link>
          </p>
        )}
        {receipt.supplierBillNumber && <p>Supplier&apos;s bill: {receipt.supplierBillNumber}</p>}
        {receipt.note && <p>Note: {receipt.note}</p>}
      </div>
      <DataTable
        rowKey={(l) => l.line.id}
        rows={lines}
        columns={[
          { header: "Material", cell: (l) => l.material },
          { header: "Accepted", cell: ({ line }) => formatQuantity(line.quantity, line.unit) },
          {
            header: "Into stock",
            cell: ({ line, stockUnit }) => formatQuantity(Number(line.quantity) * Number(line.unitSize), stockUnit),
          },
          { header: "Rejected", cell: ({ line }) => (Number(line.rejectedQuantity) ? formatQuantity(line.rejectedQuantity, line.unit) : "—") },
          { header: "Price", cell: ({ line }) => `${money(line.price)} / ${line.unit}` },
          { header: "Amount", cell: ({ line }) => money(line.amount) },
          { header: "Batch", cell: ({ line }) => line.batch ?? "—" },
          { header: "Expires", cell: ({ line }) => line.expiresOn ?? "—" },
        ]}
      />
      <p className="text-right text-base font-semibold text-slate-900">Total {money(receipt.total)}</p>
      {!receipt.reversedAt && can(role, "approveStock") && (
        <div className="max-w-md">
          <DetailsPanel label="Entered wrongly?">
            <p className="mb-3 text-sm text-slate-500">
              A receipt is never edited. Undo it here, then enter it again. Both stay in the history.
            </p>
            <ActionForm
              action={undoReceiptAction.bind(null, tenantSlug, outlet.id, receipt.id)}
              submit="Undo receipt"
              variant="destructive"
              confirm={`Undo ${receipt.number}? The goods leave stock again.`}
            >
              <FormField label="Reason" htmlFor="reason">
                <Input id="reason" name="reason" required />
              </FormField>
            </ActionForm>
          </DetailsPanel>
        </div>
      )}
    </div>
  );
}
