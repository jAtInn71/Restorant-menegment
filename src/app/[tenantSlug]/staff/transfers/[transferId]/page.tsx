import { notFound } from "next/navigation";
import { cancelTransferAction, receiveTransferAction } from "@/app/[tenantSlug]/staff/stock-actions";
import { TransferBadge } from "@/app/[tenantSlug]/staff/transfers/transfer-badge";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { PrintButton } from "@/components/ui/print-button";
import { getTransfer } from "@/db/queries/central-kitchen";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { formatQuantity } from "@/lib/stock";
import { requirePermission } from "@/lib/tenant-context";

export default async function TransferPage({ params }: { params: Promise<{ tenantSlug: string; transferId: string }> }) {
  const { tenantSlug, transferId } = await params;
  const { tenant, role, outlet } = await requirePermission(tenantSlug, "viewStock");
  const found = await getTransfer(outlet.id, transferId);
  if (!found) notFound();
  const { transfer, from, to, lines } = found;
  const open = transfer.status === "sent" && can(role, "manageStock");
  const target = [tenantSlug, outlet.id, transfer.id] as const;
  const twoGstins = from.gstin && to.gstin && from.gstin !== to.gstin;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={transfer.number}
        description={`${from.name} to ${to.name}`}
        actions={
          <>
            <TransferBadge status={transfer.status} />
            <PrintButton />
          </>
        }
      />
      <p className="text-sm text-slate-600">
        Sent {formatDateTime(transfer.sentAt, tenant.timezone)}
        {found.sentBy && ` by ${found.sentBy}`}
        {transfer.closedAt && `. ${transfer.status === "received" ? "Received" : "Cancelled"} ${formatDateTime(transfer.closedAt, tenant.timezone)}`}
        {transfer.closedAt && found.closedBy && ` by ${found.closedBy}`}
        {transfer.note && `. ${transfer.note}`}
      </p>
      {twoGstins && (
        <p className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-900">
          These outlets have different GST numbers. Sending goods between them can need a tax invoice. Ask your accountant.
        </p>
      )}
      <DataTable
        rowKey={(l) => l.line.id}
        rows={lines}
        columns={[
          { header: "Material", cell: (l) => l.name },
          { header: "Sent", cell: (l) => formatQuantity(l.line.quantity, l.unit) },
          {
            header: "Received",
            cell: (l) =>
              l.line.receivedQuantity === null ? (
                "—"
              ) : (
                <span className={Number(l.line.receivedQuantity) < Number(l.line.quantity) ? "font-semibold text-red-700" : undefined}>
                  {formatQuantity(l.line.receivedQuantity, l.unit)}
                </span>
              ),
          },
          { header: "Value", cell: (l) => formatCurrency(l.line.value, tenant.currency) },
        ]}
      />
      {open && outlet.id === to.id && (
        <Card className="max-w-xl print:hidden">
          <CardHeader>
            <CardTitle>What arrived?</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm action={receiveTransferAction.bind(null, ...target)} submit="Received">
              {lines.map((l) => (
                <label key={l.line.id} className="flex items-center gap-3 text-sm">
                  <span className="min-w-0 flex-1 text-slate-900">{l.name}</span>
                  <input type="hidden" name="materialId" value={l.line.materialId} />
                  <Input name="quantity" inputMode="decimal" defaultValue={Number(l.line.quantity)} className="w-28" required />
                  <span className="w-8 text-slate-500">{l.unit}</span>
                </label>
              ))}
              <p className="text-xs text-slate-500">Write less if something is missing. The missing part is noted as waste at {to.name}.</p>
            </ActionForm>
          </CardContent>
        </Card>
      )}
      {open && outlet.id === from.id && (
        <div className="print:hidden">
          <ActionForm
            action={cancelTransferAction.bind(null, ...target)}
            submit="Cancel this transfer"
            variant="outline"
            size="sm"
            confirm="Cancel this transfer? The goods go back to your stock."
          />
        </div>
      )}
    </div>
  );
}
