import Link from "next/link";
import {
  cancelPlanAction,
  choosePlanAction,
  saveBillingAction,
  stopAutopayAction,
  uploadDocumentAction,
} from "@/app/[tenantSlug]/owner/subscription/actions";
import { PayBox } from "@/app/[tenantSlug]/owner/subscription/pay-box";
import { DocumentFields } from "@/app/[tenantSlug]/owner/subscription/document-fields";
import { planFacts } from "@/components/plan-facts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { DetailsPanel } from "@/components/ui/details-panel";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { getDocuments } from "@/db/queries/restaurants";
import { getInvoicesForTenant, getPlans, getUsage } from "@/db/queries/subscriptions";
import { ACCOUNT_STATUS } from "@/lib/account";
import { formatCurrency, formatDate, formatLastDay } from "@/lib/format";
import { paymentMode } from "@/lib/payments";
import { DOCUMENT_LABELS } from "@/lib/platform";
import { STATE_LIST } from "@/lib/states";
import { requirePermission } from "@/lib/tenant-context";

const day = (value: string) => formatDate(`${value}T12:00:00Z`);
const PAPER_STATUS = { waiting: "being checked", accepted: "accepted", refused: "not accepted" };

export default async function SubscriptionPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, account } = await requirePermission(tenantSlug, "administer");
  const { sub, plan, status, settings } = account;
  const [allPlans, invoices, usage, papers] = await Promise.all([
    getPlans(),
    getInvoicesForTenant(tenant.id),
    getUsage(tenant.id),
    getDocuments(tenant.id),
  ]);
  const open = invoices.find((i) => i.status === "open");
  const history = invoices.filter((i) => i.status === "paid" || i.status === "refunded");
  const nextPlan = allPlans.find((p) => p.id === sub.nextPlanId);
  const offered = allPlans.filter((p) => p.isPublic || p.id === sub.planId);
  const price = (p: (typeof allPlans)[number], interval: "monthly" | "yearly") =>
    (p.id === sub.planId && interval === sub.interval ? sub.customPrice : null) ?? (interval === "yearly" ? p.yearlyPrice : p.monthlyPrice);
  const detailsMissing = !sub.billingName || !sub.billingAddress || !sub.billingState || !sub.billingEmail;

  const summary = sub.isFree
    ? "Free of charge."
    : status === "trial"
      ? `Free until ${formatLastDay(sub.trialEndsOn)}. If you buy now, the free days are added on top.`
      : status === "active"
        ? sub.cancelledAt
          ? `Cancelled. You can use everything until ${formatLastDay(sub.paidUntil!)}.`
          : `Paid until ${formatLastDay(sub.paidUntil!)}.`
        : status === "overdue"
          ? `Was paid until ${formatLastDay(sub.paidUntil!)}. Please pay before ${day(account.until!)}.`
          : sub.paidUntil
            ? "Not paid. Choose a plan to take orders again."
            : "The free trial has ended. Choose a plan to take orders again.";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Subscription" description="Your plan with us, what you pay and your invoices." />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {plan.name} <Badge className={ACCOUNT_STATUS[status].tone}>{ACCOUNT_STATUS[status].label}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm text-slate-600">
          <p>{summary}</p>
          {nextPlan && sub.paidUntil && (
            <p>
              From {day(sub.paidUntil)} you change to {nextPlan.name}, {sub.nextInterval}.
            </p>
          )}
          {sub.autopayToken && !sub.cancelledAt && (
            <div className="flex flex-wrap items-center gap-3">
              <p>The next invoice is paid automatically.</p>
              <ActionForm action={stopAutopayAction.bind(null, tenantSlug)} submit="Stop automatic payment" variant="outline" size="sm" />
            </div>
          )}
          <dl className="flex flex-wrap gap-x-8 gap-y-2">
            {[
              ["Open outlets", usage.outlets, plan.maxOutlets],
              ["People on the team", usage.staff, plan.maxStaff],
              ["Orders this month", usage.orders, plan.maxOrders],
            ].map(([label, used, limit]) => (
              <div key={label}>
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="font-medium text-slate-900">
                  {used}
                  {limit !== null && ` of ${limit}`}
                </dd>
              </div>
            ))}
          </dl>
          {!sub.isFree && sub.paidUntil && !sub.cancelledAt && (status === "active" || status === "overdue") && (
            <DetailsPanel label="Cancel the plan">
              <ActionForm
                action={cancelPlanAction.bind(null, tenantSlug)}
                submit="Cancel the plan"
                variant="destructive"
                size="sm"
                confirm="Cancel the plan? You keep everything until the paid days end. After that the account becomes read-only."
              >
                <p>You keep everything until the paid days end. Nothing is deleted, and you can come back at any time.</p>
              </ActionForm>
            </DetailsPanel>
          )}
        </CardContent>
      </Card>

      {open && (
        <Card className="border-accent">
          <CardHeader>
            <CardTitle>To pay: {formatCurrency(open.total)}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm text-slate-600">
            <p>
              {open.planName}, {open.interval}.{Number(open.credit) > 0 && ` ${formatCurrency(open.credit)} for unused days is already taken off.`}{" "}
              <Link href={`/${tenantSlug}/owner/subscription/invoices/${open.id}`} className="font-medium text-accent">
                See the details
              </Link>
            </p>
            {open.lastError && <p className="text-red-700">The last automatic payment did not work: {open.lastError}</p>}
            <PayBox slug={tenantSlug} mode={paymentMode()} amount={formatCurrency(open.total)} bankDetails={settings.bankDetails} />
          </CardContent>
        </Card>
      )}

      {!sub.isFree && (
        <Card>
          <CardHeader>
            <CardTitle>{detailsMissing ? "First: your billing details" : "Billing details"}</CardTitle>
          </CardHeader>
          <CardContent>
            <DetailsPanel label={detailsMissing ? "Fill in" : `${sub.billingName}, ${sub.billingEmail}`} open={detailsMissing}>
              <ActionForm action={saveBillingAction.bind(null, tenantSlug)} submit="Save" successMessage="Saved">
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField label="Name on the invoice" htmlFor="billingName">
                    <Input id="billingName" name="billingName" defaultValue={sub.billingName ?? tenant.legalName ?? tenant.name} required />
                  </FormField>
                  <FormField label="Email for invoices" htmlFor="billingEmail">
                    <Input id="billingEmail" name="billingEmail" type="email" defaultValue={sub.billingEmail ?? ""} required />
                  </FormField>
                  <FormField label="Address" htmlFor="billingAddress">
                    <Input id="billingAddress" name="billingAddress" defaultValue={sub.billingAddress ?? tenant.address ?? ""} required />
                  </FormField>
                  <FormField label="State" htmlFor="billingState">
                    <Select id="billingState" name="billingState" defaultValue={sub.billingState ?? ""} required>
                      <option value="" disabled>
                        Choose
                      </option>
                      {STATE_LIST.map(([code, name]) => (
                        <option key={code} value={code}>
                          {name}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                  <FormField label="GSTIN (if you have one)" htmlFor="billingGstin">
                    <Input id="billingGstin" name="billingGstin" defaultValue={sub.billingGstin ?? ""} />
                  </FormField>
                </div>
              </ActionForm>
            </DetailsPanel>
          </CardContent>
        </Card>
      )}

      {!sub.isFree && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Plans{settings.gstin && <span className="font-normal text-slate-500"> (prices without {Number(settings.gstRate) * 100}% GST)</span>}
          </h2>
          <div className="grid gap-4 lg:grid-cols-3">
            {offered.map((p) => (
              <Card key={p.id} className="flex flex-col p-5">
                <h3 className="font-semibold">{p.name}</h3>
                <ul className="mt-2 mb-4 flex flex-col gap-1 text-sm text-slate-600">
                  {planFacts(p).map((fact) => (
                    <li key={fact}>{fact}</li>
                  ))}
                </ul>
                <div className="mt-auto flex flex-col gap-2">
                  {(["monthly", "yearly"] as const).map((interval) => {
                    const amount = price(p, interval);
                    if (amount === null) return null;
                    const current =
                      p.id === sub.planId && interval === sub.interval && status === "active" && !sub.cancelledAt && !sub.nextPlanId;
                    return (
                      <ActionForm
                        key={interval}
                        action={choosePlanAction.bind(null, tenantSlug)}
                        submit={current ? "Your plan" : `${formatCurrency(amount)} a ${interval === "yearly" ? "year" : "month"}`}
                        disabled={current}
                        variant={interval === "monthly" ? "primary" : "outline"}
                      >
                        <input type="hidden" name="planId" value={p.id} />
                        <input type="hidden" name="interval" value={interval} />
                      </ActionForm>
                    );
                  })}
                  {price(p, "monthly") === null && price(p, "yearly") === null && (
                    <Link href={`/${tenantSlug}/owner/support`} className="text-sm font-medium text-accent">
                      Ask us for a price
                    </Link>
                  )}
                </div>
              </Card>
            ))}
          </div>
          <p className="text-sm text-slate-500">
            A bigger plan starts at once and you pay only the difference. A smaller plan starts when your paid days end.
          </p>
        </section>
      )}

      {history.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-slate-900">Invoices</h2>
          <DataTable
            rowKey={(i) => i.id}
            rows={history}
            columns={[
              {
                header: "Invoice",
                cell: (i) => (
                  <Link href={`/${tenantSlug}/owner/subscription/invoices/${i.id}`} className="font-medium text-accent">
                    {i.number}
                  </Link>
                ),
              },
              { header: "Paid on", cell: (i) => formatDate(i.paidAt!) },
              { header: "For", cell: (i) => `${i.planName}, until ${formatLastDay(i.periodEnd!)}` },
              { header: "Amount", cell: (i) => `${formatCurrency(i.total)}${i.status === "refunded" ? " (refunded)" : ""}` },
            ]}
          />
        </section>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Business papers</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm text-slate-600">
          <p>
            {tenant.approval === "approved"
              ? "We have checked your restaurant."
              : "We check every new restaurant. Upload your PAN card, and your GST certificate and FSSAI licence if you have them. You can work while you wait."}
          </p>
          {papers.map((paper) => (
            <p key={paper.id}>
              <a href={`/files/documents/${paper.id}`} target="_blank" className="font-medium text-accent">
                {DOCUMENT_LABELS[paper.kind]}
              </a>
              {`: ${PAPER_STATUS[paper.status]}`}
              {paper.expiresOn && `, valid until ${day(paper.expiresOn)}`}
              {paper.note && `. ${paper.note}`}
            </p>
          ))}
          <DetailsPanel label="Upload a paper">
            <ActionForm action={uploadDocumentAction.bind(null, tenantSlug)} submit="Upload" successMessage="Uploaded">
              <DocumentFields />
            </ActionForm>
          </DetailsPanel>
        </CardContent>
      </Card>
    </div>
  );
}
