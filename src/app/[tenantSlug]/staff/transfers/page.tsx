import Link from "next/link";
import { sendTransferAction } from "@/app/[tenantSlug]/staff/stock-actions";
import { TransferBadge } from "@/app/[tenantSlug]/staff/transfers/transfer-badge";
import { MaterialRows } from "@/components/stock-rows";
import { ActionForm } from "@/components/ui/action-form";
import { DataTable } from "@/components/ui/data-table";
import { DetailsPanel } from "@/components/ui/details-panel";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { db } from "@/db";
import { getTransfers } from "@/db/queries/central-kitchen";
import { getMaterialUnits } from "@/db/queries/materials";
import { getOutlets } from "@/db/queries/outlets";
import { formatDateTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/tenant-context";

export default async function TransfersPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, role, outlet } = await requirePermission(tenantSlug, "viewStock");
  const canSend = can(role, "manageStock");
  const [transfers, outlets, materials] = await Promise.all([
    getTransfers(outlet.id, 100),
    getOutlets(tenant.id, { onlyActive: true }),
    canSend ? getMaterialUnits(db, tenant.id) : [],
  ]);
  const others = outlets.filter((o) => o.id !== outlet.id);
  const waiting = transfers.filter((t) => t.transfer.status === "sent" && t.to.id === outlet.id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Transfers" description={`Goods sent from and to ${outlet.name}`} />
      {others.length === 0 && transfers.length === 0 && (
        <p className="text-sm text-slate-600">You have one outlet. Once you add a second one, or a central kitchen, you can send goods between them here.</p>
      )}
      {waiting.length > 0 && (
        <div className="flex flex-col gap-2 rounded-[var(--radius-md)] bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-medium">On the way to you. Check the goods when they arrive:</p>
          <ul className="flex flex-col gap-1">
            {waiting.map((t) => (
              <li key={t.transfer.id}>
                <Link href={`/${tenantSlug}/staff/transfers/${t.transfer.id}`} className="font-medium underline">
                  {t.transfer.number} from {t.from.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {canSend && others.length > 0 && (
        <DetailsPanel label="Send goods to another outlet">
          <ActionForm action={sendTransferAction.bind(null, tenantSlug, outlet.id)} submit="Send" confirm={`Send these goods? They leave the stock of ${outlet.name} now.`}>
            <FormField label="To" htmlFor="toOutletId">
              <Select id="toOutletId" name="toOutletId" className="sm:max-w-sm" required>
                {others.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <MaterialRows name="lines" materials={materials} fields={["quantity"]} />
            <FormField label="Note (optional)" htmlFor="note">
              <Input id="note" name="note" />
            </FormField>
          </ActionForm>
        </DetailsPanel>
      )}
      {transfers.length > 0 && (
        <DataTable
          rowKey={(t) => t.transfer.id}
          rows={transfers}
          columns={[
            {
              header: "Number",
              cell: (t) => (
                <Link href={`/${tenantSlug}/staff/transfers/${t.transfer.id}`} className="font-medium text-accent hover:underline">
                  {t.transfer.number}
                </Link>
              ),
            },
            { header: "From", cell: (t) => t.from.name },
            { header: "To", cell: (t) => t.to.name },
            { header: "Sent", cell: (t) => formatDateTime(t.transfer.sentAt, tenant.timezone) },
            { header: "", cell: (t) => <TransferBadge status={t.transfer.status} /> },
          ]}
        />
      )}
    </div>
  );
}
