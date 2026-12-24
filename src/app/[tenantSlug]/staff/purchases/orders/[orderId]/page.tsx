import Link from "next/link";
import { notFound } from "next/navigation";
import {
  approvePurchaseOrderAction,
  endPurchaseOrderAction,
  receiveGoodsAction,
  sendPurchaseOrderAction,
} from "@/app/[tenantSlug]/staff/stock-actions";
import { MaterialRows } from "@/components/stock-rows";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { DetailsPanel } from "@/components/ui/details-panel";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { PrintButton } from "@/components/ui/print-button";
import { getPurchaseOrder } from "@/db/queries/purchases";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { canReceive, PURCHASE_STATUS } from "@/lib/purchase-status";
import { formatQuantity, lineAmount } from "@/lib/stock";
import { requirePermission } from "@/lib/tenant-context";
import { isUuid } from "@/lib/utils";

export default async function PurchaseOrderPage({ params }: { params: Promise<{ tenantSlug: string; orderId: string }> }) {
  const { tenantSlug, orderId } = await params;
  const { tenant, role, outlet } = await requirePermission(tenantSlug, "viewStock");
  const found = isUuid(orderId) ? await getPurchaseOrder(outlet.id, orderId) : null;
  if (!found) notFound();
  const { order, supplier, lines, receipts } = found;
  const money = (amount: number | string) => formatCurrency(amount, tenant.currency);
  const base = `/${tenantSlug}/staff/purchases`;
  const canManage = can(role, "manageStock");
  const open = order.status === "draft" || canReceive(order.status);
  const overLimit = role !== "owner" && Number(order.total) > Number(tenant.managerPurchaseLimit);
  const missing = (line: (typeof lines)[number]["line"]) =>
    Math.max(Math.round((Number(line.quantity) - Number(line.receivedQuantity)) * 1000) / 1000, 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Purchase order ${order.number}`}
        description={`${tenant.name}, ${outlet.name}`}
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <Link href={base} className={buttonVariants("outline", "sm")}>
              All purchases
            </Link>
            <PrintButton />
          </div>
        }
      />
      <div className="flex flex-col gap-1 text-sm text-slate-700">
        <p>
          <span className="font-semibold text-slate-900">To: {supplier.name}</span>
          {supplier.phone && ` · ${supplier.phone}`}
          {supplier.gstin && ` · GSTIN ${supplier.gstin}`}
        </p>
        {outlet.address && <p>Deliver to: {outlet.address}</p>}
        {order.expectedOn && <p>Expected on: {order.expectedOn}</p>}
        {order.note && <p>Note: {order.note}</p>}
        <p className="flex flex-wrap items-center gap-2 print:hidden">
          <Badge className={PURCHASE_STATUS[order.status].className}>{PURCHASE_STATUS[order.status].label}</Badge>
          <span className="text-slate-500">
            Written {formatDateTime(order.createdAt, tenant.timezone)}
            {found.createdByName && ` by ${found.createdByName}`}
            {order.approvedAt && `, approved${found.approvedByName ? ` by ${found.approvedByName}` : ""}`}
          </span>
        </p>
        {order.closeReason && <p className="print:hidden">Reason: {order.closeReason}</p>}
      </div>

      <DataTable
        rowKey={(l) => l.line.id}
        rows={lines}
        columns={[
          { header: "Material", cell: (l) => l.material },
          {
            header: "Ordered",
            cell: ({ line, stockUnit }) =>
              `${formatQuantity(line.quantity, line.unit)}${line.unit === stockUnit ? "" : ` (${formatQuantity(line.unitSize, stockUnit)} each)`}`,
          },
          { header: "Received", className: "print:hidden", cell: ({ line }) => formatQuantity(line.receivedQuantity, line.unit) },
          { header: "Price", cell: ({ line }) => `${money(line.price)} / ${line.unit}` },
          { header: "Amount", cell: ({ line }) => money(lineAmount(line.quantity, line.price) / 100) },
        ]}
      />
      <p className="text-right text-base font-semibold text-slate-900">Total {money(order.total)}</p>

      <div className="flex flex-col gap-4 print:hidden">
        {order.status === "draft" && canManage && (
          <div className="flex flex-wrap items-start gap-3">
            {can(role, "approveStock") &&
              (overLimit ? (
                <p className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-800">
                  This is more than {money(tenant.managerPurchaseLimit)}, so only an owner can approve it.
                </p>
              ) : (
                <ActionForm action={approvePurchaseOrderAction.bind(null, tenantSlug, outlet.id, order.id)} submit="Approve" />
              ))}
            <Link href={`${base}/orders/${order.id}/edit`} className={buttonVariants("outline")}>
              Change
            </Link>
            {!can(role, "approveStock") && <p className="text-sm text-slate-500">A manager or owner has to approve this order.</p>}
          </div>
        )}
        {order.status === "approved" && canManage && (
          <div className="flex flex-wrap items-center gap-3">
            <ActionForm action={sendPurchaseOrderAction.bind(null, tenantSlug, outlet.id, order.id)} submit="Mark as sent" />
            <p className="text-sm text-slate-500">Print it or call the supplier first. This app does not send it for you.</p>
          </div>
        )}
        {canReceive(order.status) && canManage && (
          <Card className="max-w-4xl">
            <CardHeader>
              <CardTitle>Goods arrived</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="mb-3 text-sm text-slate-500">
                Write what you really accepted and paid. Put damaged goods you sent back under Rejected; they do not enter stock.
              </p>
              <ActionForm action={receiveGoodsAction.bind(null, tenantSlug, outlet.id, order.id)} submit="Add to stock">
                <MaterialRows
                  name="lines"
                  fixed
                  materials={lines.map(({ line, material, stockUnit }) => ({
                    id: line.materialId,
                    name: material,
                    unit: stockUnit,
                    units: [{ name: line.unit, size: Number(line.unitSize) }],
                  }))}
                  fields={["quantity", "rejectedQuantity", "price", "batch", "expiresOn"]}
                  labels={{ quantity: "Accepted" }}
                  currency={tenant.currency}
                  initial={lines.map(({ line }) => ({
                    materialId: line.materialId,
                    unit: line.unit,
                    quantity: String(missing(line)),
                    price: String(Number(line.price)),
                  }))}
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField label="Supplier's bill number (optional)" htmlFor="supplierBillNumber">
                    <Input id="supplierBillNumber" name="supplierBillNumber" />
                  </FormField>
                  <FormField label="Note (optional)" htmlFor="receiptNote">
                    <Input id="receiptNote" name="note" />
                  </FormField>
                </div>
              </ActionForm>
            </CardContent>
          </Card>
        )}
        {open && canManage && (
          <div className="max-w-md">
            <DetailsPanel label={order.status === "partly_received" ? "The rest is not coming" : "Cancel this order"}>
              <ActionForm
                action={endPurchaseOrderAction.bind(null, tenantSlug, outlet.id, order.id)}
                submit={order.status === "partly_received" ? "Close order" : "Cancel order"}
                variant="destructive"
              >
                <FormField label="Reason" htmlFor="reason">
                  <Input id="reason" name="reason" required />
                </FormField>
              </ActionForm>
            </DetailsPanel>
          </div>
        )}
        {receipts.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-slate-900">Goods received</h2>
            <ul className="flex flex-col gap-1 text-sm">
              {receipts.map((r) => (
                <li key={r.id}>
                  <Link href={`${base}/receipts/${r.id}`} className="font-medium text-accent hover:underline">
                    {r.number}
                  </Link>{" "}
                  · {formatDateTime(r.receivedAt, tenant.timezone)} · {money(r.total)}
                  {r.reversedAt && " · undone"}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
