import { notFound } from "next/navigation";
import {
  confirmPaymentAction,
  endConnectionAction,
  recordPaymentAction,
  refusePaymentAction,
  reversePaymentAction,
  savePrivatePricesAction,
  saveTermsAction,
} from "@/app/supplier/[organizationId]/actions";
import { OrderTable } from "@/app/supplier/[organizationId]/order-table";
import { PaymentFields } from "@/components/supplier-payment-fields";
import { formatPaise, formatPlainDay, StatementTable } from "@/components/supplier-papers";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent } from "@/components/ui/card";
import { DetailsPanel } from "@/components/ui/details-panel";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { PrintButton } from "@/components/ui/print-button";
import { StatCard } from "@/components/ui/stat-card";
import { getConnectionProducts } from "@/db/queries/supplier-connections";
import { getCustomer, getStatement } from "@/db/queries/supplier-money";
import { getSupplierOrders } from "@/db/queries/supplier-orders";
import { formatCurrency } from "@/lib/format";
import { formatQuantity } from "@/lib/stock";
import { SUPPLIER_PAYMENT_LABELS } from "@/lib/supplier";
import { requireSupplierAccess } from "@/lib/supplier-context";
import { isUuid } from "@/lib/utils";

export default async function CustomerPage({ params }: { params: Promise<{ organizationId: string; connectionId: string }> }) {
  const { organizationId, connectionId } = await params;
  const { organization, role, base } = await requireSupplierAccess(organizationId);
  const found = isUuid(connectionId) ? await getCustomer(organization.id, connectionId) : null;
  if (!found) notFound();
  const { connection, restaurant } = found;
  const [statement, products, orders] = await Promise.all([
    getStatement(connectionId),
    getConnectionProducts(connectionId),
    getSupplierOrders(organization.id, { connectionId, limit: 10 }),
  ]);
  const owner = role === "owner";
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={restaurant.name}
        description={[restaurant.address, restaurant.phone].filter(Boolean).join(" · ") || undefined}
        actions={<PrintButton />}
      />
      {connection.status === "ended" && (
        <p className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-900">
          The connection was ended by {connection.endedBy === "supplier" ? "you" : "the restaurant"}. No new orders come in, but open orders and
          payments can still be finished.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label={statement.balance.due < 0 ? "Paid in advance" : "Owes you"} value={formatPaise(Math.abs(statement.balance.due))} />
        <StatCard label="Of that, late" value={formatPaise(statement.balance.late)} />
        <StatCard
          label="Credit used"
          value={`${formatPaise(statement.balance.used)}${connection.creditLimit === null ? "" : ` of ${formatCurrency(connection.creditLimit)}`}`}
        />
      </div>

      {statement.waiting.map((p) => (
        <Card key={p.id} className="max-w-2xl print:hidden">
          <CardContent className="flex flex-col gap-3 pt-5 text-sm">
            <p>
              The restaurant says it paid <strong>{formatCurrency(p.amount)}</strong> on {formatPlainDay(p.paidOn)} by{" "}
              {SUPPLIER_PAYMENT_LABELS[p.method]}
              {p.reference && ` (${p.reference})`}. Did the money come?
            </p>
            <ActionForm action={confirmPaymentAction.bind(null, organization.id, p.id)} submit="Yes, it came" size="sm" />
            <DetailsPanel label="No, it did not come">
              <ActionForm action={refusePaymentAction.bind(null, organization.id, p.id)} submit="Tell the restaurant" variant="destructive" size="sm">
                <FormField label="Reason" htmlFor={`refuse-${p.id}`}>
                  <Input id={`refuse-${p.id}`} name="reason" required />
                </FormField>
              </ActionForm>
            </DetailsPanel>
          </CardContent>
        </Card>
      ))}

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-slate-900">Statement</h2>
        <StatementTable
          rows={statement.rows}
          billPath={`${base}/bills`}
          action={
            owner
              ? (paymentId) => (
                  <DetailsPanel label="Take back">
                    <ActionForm action={reversePaymentAction.bind(null, organization.id, paymentId)} submit="Take back payment" variant="destructive" size="sm">
                      <Input name="reason" aria-label="Reason" placeholder="Reason" required />
                    </ActionForm>
                  </DetailsPanel>
                )
              : undefined
          }
        />
      </section>

      <div className="flex max-w-3xl flex-col gap-3 print:hidden">
        <DetailsPanel label="Write down a payment">
          <ActionForm action={recordPaymentAction.bind(null, organization.id, connectionId)} submit="Save payment" successMessage="Saved">
            <PaymentFields />
          </ActionForm>
        </DetailsPanel>
        {owner && connection.status === "active" && (
          <>
            <DetailsPanel label="Credit limit and payment days">
              <ActionForm action={saveTermsAction.bind(null, organization.id, connectionId)} submit="Save" successMessage="Saved">
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField label="Credit limit in ₹ (empty = no limit)" htmlFor="creditLimit">
                    <Input id="creditLimit" name="creditLimit" inputMode="decimal" defaultValue={connection.creditLimit === null ? "" : String(Number(connection.creditLimit))} />
                  </FormField>
                  <FormField label="Days to pay after the invoice (0 = same day)" htmlFor="paymentDays">
                    <Input id="paymentDays" name="paymentDays" inputMode="numeric" defaultValue={connection.paymentDays} required />
                  </FormField>
                </div>
              </ActionForm>
            </DetailsPanel>
            <DetailsPanel label="Private prices for this restaurant">
              {products.length === 0 ? (
                <p className="text-sm text-slate-500">Add your products first.</p>
              ) : (
                <ActionForm action={savePrivatePricesAction.bind(null, organization.id, connectionId)} submit="Save prices" successMessage="Saved">
                  <p className="text-sm text-slate-500">
                    Only {restaurant.name} sees these. Leave a price empty to use your normal one. Orders already agreed keep their price.
                  </p>
                  {products.map(({ product, privatePrice }) => (
                    <label key={product.id} className="flex items-center gap-3 text-sm">
                      <span className="flex-1">
                        {product.name}, {product.pack === product.unit ? product.unit : `${product.pack} of ${formatQuantity(product.size, product.unit)}`}
                      </span>
                      <Input
                        name={`price:${product.id}`}
                        inputMode="decimal"
                        placeholder={String(Number(product.price))}
                        defaultValue={privatePrice === null ? "" : String(Number(privatePrice))}
                        className="w-28"
                      />
                    </label>
                  ))}
                </ActionForm>
              )}
            </DetailsPanel>
            <DetailsPanel label="End this connection">
              <p className="mb-3 text-sm text-slate-500">
                {restaurant.name} can then send you no new orders. Open orders and payments can still be finished.
              </p>
              <ActionForm
                action={endConnectionAction.bind(null, organization.id, connectionId)}
                submit="End connection"
                variant="destructive"
                confirm={`End the connection with ${restaurant.name}?`}
              />
            </DetailsPanel>
          </>
        )}
      </div>

      <section className="flex flex-col gap-3 print:hidden">
        <h2 className="text-sm font-semibold text-slate-900">Latest orders</h2>
        <OrderTable rows={orders} base={base} />
      </section>
    </div>
  );
}
