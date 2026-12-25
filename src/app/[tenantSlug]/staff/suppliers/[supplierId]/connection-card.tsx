import Link from "next/link";
import { endSupplierConnectionAction, inviteSupplierAction } from "@/app/[tenantSlug]/staff/suppliers/actions";
import { formatPaise } from "@/components/supplier-papers";
import { ActionForm } from "@/components/ui/action-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DetailsPanel } from "@/components/ui/details-panel";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { LinkForm } from "@/components/ui/link-form";
import { db } from "@/db";
import type { Supplier } from "@/db/queries/purchases";
import { getConnection, LINK_DAYS } from "@/db/queries/supplier-connections";
import { getBalances } from "@/db/queries/supplier-money";
import { formatCurrency, formatDate } from "@/lib/format";
import { can, type TenantRole } from "@/lib/permissions";

/** Everything about ordering online from one supplier: the invitation, the company behind it, and the money. */
export async function ConnectionCard({
  tenantSlug,
  outletId,
  role,
  supplier,
}: {
  tenantSlug: string;
  outletId: string;
  role: TenantRole;
  supplier: Supplier;
}) {
  const { current, ended } = await getConnection(supplier.tenantId, supplier.id);
  const mayConnect = can(role, "approveStock");
  const mayPay = can(role, "paySuppliers");
  const base = `/${tenantSlug}/staff/suppliers/${supplier.id}`;
  const active = current?.connection.status === "active" ? current : null;
  const invited = current?.connection.status === "invited" ? current.connection : null;
  const [balance] = active && mayPay ? await getBalances(db, [active.connection.id]) : [];
  if (!active && !mayConnect && ended.length === 0) return null;
  const expired = !!invited && invited.expiresAt! <= new Date();

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>{active ? "Connected: orders go online" : "Order online from this supplier"}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm text-slate-700">
        {active && active.company ? (
          <>
            {active.company.suspendedAt && (
              <p className="rounded-[var(--radius-md)] bg-red-50 p-3 text-red-800">
                This company is switched off by the platform. Orders do not reach it now; send them yourself.
              </p>
            )}
            <div>
              <p className="font-semibold text-slate-900">{active.company.legalName ?? active.company.name}</p>
              <p>{[active.company.phone, active.company.email, active.company.gstin && `GSTIN ${active.company.gstin}`].filter(Boolean).join(" · ")}</p>
              {active.company.address && <p>{active.company.address}</p>}
              {active.company.deliveryAreas.length > 0 && <p>Delivers to: {active.company.deliveryAreas.join(", ")}</p>}
              <p className="text-slate-500">
                Connected since {formatDate(active.connection.connectedAt!)}.{" "}
                {active.connection.paymentDays > 0 ? `Pay within ${active.connection.paymentDays} days.` : "Pay on delivery."}
                {active.connection.creditLimit !== null && ` Credit limit ${formatCurrency(active.connection.creditLimit)}.`}
              </p>
            </div>
            {balance && (
              <p>
                {balance.due < 0 ? "Paid in advance" : "You owe"}: <strong>{formatPaise(Math.abs(balance.due))}</strong>
                {balance.late > 0 && <span className="text-red-700"> · {formatPaise(balance.late)} of it is late</span>}
                {balance.notInvoiced > 0 && ` · ${formatPaise(balance.notInvoiced)} ordered or received without an invoice yet`}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Link href={`${base}/products`} className={buttonVariants("outline", "sm")}>
                Products and prices
              </Link>
              {mayPay && (
                <Link href={`${base}/account`} className={buttonVariants("outline", "sm")}>
                  Statement and payments
                </Link>
              )}
            </div>
            {mayConnect && (
              <DetailsPanel label="End this connection">
                <p className="mb-3 text-slate-500">New orders then go by phone or print again. Open orders and payments can still be finished.</p>
                <ActionForm
                  action={endSupplierConnectionAction.bind(null, tenantSlug, outletId, active.connection.id)}
                  submit="End connection"
                  variant="destructive"
                  confirm={`End the online connection with ${supplier.name}?`}
                />
              </DetailsPanel>
            )}
          </>
        ) : (
          mayConnect && (
            <>
              <p>
                Send {supplier.name} a link. After they accept, your purchase orders reach them at once, they can accept, change or reject them, and
                you see deliveries, invoices and what you owe. It is free for them.
              </p>
              {invited && (
                <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-md)] bg-slate-50 p-3">
                  <p className="flex-1">
                    {expired ? "The last link is too old. Make a new one." : `A link was made. It works until ${formatDate(invited.expiresAt!)}.`}
                  </p>
                  <ActionForm
                    action={endSupplierConnectionAction.bind(null, tenantSlug, outletId, invited.id)}
                    submit="Take back"
                    variant="outline"
                    size="sm"
                  />
                </div>
              )}
              <LinkForm
                action={inviteSupplierAction.bind(null, tenantSlug, outletId, supplier.id)}
                submit={invited ? "Make a new link" : "Connect"}
                hint={`Send this link to the supplier, for example by WhatsApp. If you gave an email, we mailed it too. It works once, for ${LINK_DAYS} days, and is shown only now.`}
              >
                <FormField label="Supplier's email (optional)" htmlFor="connect-email">
                  <Input id="connect-email" name="email" type="email" defaultValue={supplier.email ?? ""} />
                </FormField>
              </LinkForm>
            </>
          )
        )}
        {mayPay &&
          ended.map(({ connection, company }) => (
            <p key={connection.id} className="text-slate-500">
              Connection with {company?.name} ended {formatDate(connection.endedAt!)}.{" "}
              <Link href={`${base}/account?connection=${connection.id}`} className="font-medium text-accent hover:underline">
                Statement
              </Link>
            </p>
          ))}
      </CardContent>
    </Card>
  );
}
