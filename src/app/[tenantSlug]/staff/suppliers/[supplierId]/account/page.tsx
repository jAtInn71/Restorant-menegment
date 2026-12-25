import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { reportPaymentAction } from "@/app/[tenantSlug]/staff/suppliers/actions";
import { PaymentFields } from "@/components/supplier-payment-fields";
import { formatPaise, formatPlainDay, StatementTable } from "@/components/supplier-papers";
import { ActionForm } from "@/components/ui/action-form";
import { buttonVariants } from "@/components/ui/button";
import { DetailsPanel } from "@/components/ui/details-panel";
import { PageHeader } from "@/components/ui/page-header";
import { PrintButton } from "@/components/ui/print-button";
import { StatCard } from "@/components/ui/stat-card";
import { getSupplier } from "@/db/queries/purchases";
import { getConnection } from "@/db/queries/supplier-connections";
import { getStatement } from "@/db/queries/supplier-money";
import { formatCurrency } from "@/lib/format";
import { SUPPLIER_PAYMENT_LABELS } from "@/lib/supplier";
import { requirePermission } from "@/lib/tenant-context";
import { isUuid } from "@/lib/utils";

export default async function SupplierAccountPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string; supplierId: string }>;
  searchParams: Promise<{ connection?: string }>;
}) {
  const { tenantSlug, supplierId } = await params;
  const { tenant, outlet } = await requirePermission(tenantSlug, "paySuppliers");
  const found = isUuid(supplierId) ? await getSupplier(tenant.id, supplierId) : null;
  if (!found) notFound();
  const back = `/${tenantSlug}/staff/suppliers/${supplierId}`;
  const { current, ended } = await getConnection(tenant.id, supplierId);
  const wanted = (await searchParams).connection;
  const shown = wanted ? ended.find((e) => e.connection.id === wanted) : current?.connection.status === "active" ? current : ended[0];
  if (!shown) redirect(back);
  const { connection, company } = shown;
  const statement = await getStatement(connection.id);
  const { balance } = statement;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Statement: ${found.supplier.name}`}
        description={`All outlets of ${tenant.name} together${connection.status === "ended" ? " · this connection has ended" : ""}`}
        actions={
          <div className="flex gap-2 print:hidden">
            <Link href={back} className={buttonVariants("outline", "sm")}>
              Back to the supplier
            </Link>
            <PrintButton />
          </div>
        }
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label={balance.due < 0 ? "Paid in advance" : "You owe"} value={formatPaise(Math.abs(balance.due))} />
        <StatCard label="Of that, late" value={formatPaise(balance.late)} />
        <StatCard
          label="Credit used"
          value={`${formatPaise(balance.used)}${connection.creditLimit === null ? "" : ` of ${formatCurrency(connection.creditLimit)}`}`}
        />
      </div>
      {company?.paymentDetails && (
        <div className="text-sm text-slate-700">
          <p className="font-medium text-slate-900">How to pay them</p>
          <p className="whitespace-pre-line">{company.paymentDetails}</p>
        </div>
      )}
      {statement.waiting.length > 0 && (
        <ul className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-900">
          {statement.waiting.map((p) => (
            <li key={p.id}>
              Payment of {formatCurrency(p.amount)} on {formatPlainDay(p.paidOn)} by {SUPPLIER_PAYMENT_LABELS[p.method]} waits until the supplier
              confirms it.
            </li>
          ))}
        </ul>
      )}
      {statement.refused.length > 0 && (
        <ul className="rounded-[var(--radius-md)] bg-red-50 p-3 text-sm text-red-800">
          {statement.refused.map((p) => (
            <li key={p.id}>
              The supplier says the payment of {formatCurrency(p.amount)} on {formatPlainDay(p.paidOn)} did not come: {p.reason}
            </li>
          ))}
        </ul>
      )}
      <StatementTable rows={statement.rows} billPath={`/${tenantSlug}/staff/purchases/bills`} />
      <div className="max-w-2xl print:hidden">
        <DetailsPanel label="We paid: tell the supplier">
          <p className="mb-3 text-sm text-slate-500">
            This does not move any money. Pay by bank, UPI or cash first, then write it here. It counts after the supplier confirms it.
          </p>
          <ActionForm
            action={reportPaymentAction.bind(null, tenantSlug, outlet.id, connection.id)}
            submit="Save payment"
            successMessage="Saved. The supplier has to confirm it."
          >
            <PaymentFields />
          </ActionForm>
        </DetailsPanel>
      </div>
    </div>
  );
}
