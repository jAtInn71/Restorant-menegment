import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  cancelInvoiceAction,
  checkDocumentAction,
  closeAction,
  freeAction,
  moduleAction,
  priceAction,
  recordPaymentAction,
  refundAction,
  reopenAction,
  reviewAction,
  supportViewAction,
  suspendAction,
  trialAction,
} from "@/app/admin/restaurants/actions";
import { TicketStatus } from "@/components/ticket-thread";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DetailsPanel } from "@/components/ui/details-panel";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { getPlatformAudit } from "@/db/queries/platform";
import { getDocuments, getRestaurant } from "@/db/queries/restaurants";
import { getAccount, getInvoicesForTenant, getPlans, getUsage } from "@/db/queries/subscriptions";
import { getTickets, SUPPORT_MINUTES } from "@/db/queries/support";
import { db } from "@/db";
import { ACCOUNT_STATUS } from "@/lib/account";
import { formatCurrency, formatDate, formatDateTime, formatDay, formatLastDay } from "@/lib/format";
import { ROLE_LABELS, type TenantRole } from "@/lib/permissions";
import { DOCUMENT_LABELS, MODULE_LABELS, MODULES, platformCan } from "@/lib/platform";
import { requirePlatform } from "@/lib/platform-context";
import { STATES } from "@/lib/states";
import { isUuid } from "@/lib/utils";

const Reason = ({ id }: { id: string }) => (
  <FormField label="Reason" htmlFor={id}>
    <Input id={id} name="reason" required minLength={3} maxLength={300} />
  </FormField>
);
const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <Card>
    <CardHeader>
      <CardTitle>{title}</CardTitle>
    </CardHeader>
    <CardContent className="flex flex-col gap-3 text-sm text-slate-600">{children}</CardContent>
  </Card>
);
const APPROVAL = { applied: "Not checked yet", approved: "Approved", rejected: "Refused" };
const PAPER = { waiting: "to check", accepted: "accepted", refused: "refused" };

export default async function RestaurantAdminPage({ params }: { params: Promise<{ tenantId: string }> }) {
  const { role } = await requirePlatform("view");
  const { tenantId: id } = await params;
  const tenant = isUuid(id) ? await db.query.tenants.findFirst({ where: (t, { eq }) => eq(t.id, id) }) : undefined;
  if (!tenant) notFound();
  const may = (p: Parameters<typeof platformCan>[1]) => platformCan(role, p);
  const [account, info, usage, plans, invoices, papers, tickets, history] = await Promise.all([
    getAccount(id),
    getRestaurant(id),
    getUsage(id),
    getPlans(),
    getInvoicesForTenant(id),
    getDocuments(id),
    may("support") ? getTickets({ tenantId: id }) : [],
    getPlatformAudit({ limit: 20, tenantId: id }),
  ]);
  const { sub, plan, status } = account;
  const owner = info.team.find((m) => m.role === "owner");
  const switchedOff = !!tenant.suspendedAt || !!tenant.closedAt;
  const limit = (n: number | null) => (n === null ? "" : ` of ${n}`);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={tenant.name} description={`/${tenant.slug} · joined ${formatDate(tenant.createdAt)}`} />
      <div className="flex flex-wrap gap-2">
        <Badge className={ACCOUNT_STATUS[status].tone}>{ACCOUNT_STATUS[status].label}</Badge>
        <Badge className="bg-slate-100 text-slate-700">{APPROVAL[tenant.approval]}</Badge>
      </div>
      {tenant.suspendReason && <p className="rounded-[var(--radius-md)] bg-red-50 p-3 text-sm text-red-900">Switched off: {tenant.suspendReason}</p>}

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Section title="Restaurant">
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {[
              ["Owner", owner ? `${owner.name ?? ""} ${owner.email}` : "None"],
              ["Phone", tenant.phone ?? "None"],
              ["Address", tenant.address ?? "Not filled in"],
              ["Open outlets", `${usage.outlets}${limit(plan.maxOutlets)}`],
              ["People on the team", `${usage.staff}${limit(plan.maxStaff)}`],
              ["Orders this month", `${usage.orders}${limit(plan.maxOrders)}`],
              ["Orders in total", info.orderCount],
              ["Last activity", info.lastActivity ? formatDateTime(info.lastActivity) : "None"],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0 break-words">
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="text-slate-900">{value}</dd>
              </div>
            ))}
          </dl>
          <DetailsPanel label={`Team (${info.team.filter((m) => m.role !== "customer").length})`}>
            <ul className="flex flex-col gap-1">
              {info.team
                .filter((m) => m.role !== "customer")
                .map((m) => (
                  <li key={m.id}>
                    {m.email}, {ROLE_LABELS[m.role as Exclude<TenantRole, "customer">]}
                  </li>
                ))}
            </ul>
          </DetailsPanel>
          {may("support") && !switchedOff && (
            <DetailsPanel label="Look at their screens">
              <ActionForm action={supportViewAction.bind(null, id)} submit="Open support view" variant="outline" size="sm">
                <p>
                  You see what the owner sees for {SUPPORT_MINUTES} minutes and cannot change anything. The owner finds your reason in their
                  activity list.
                </p>
                <Reason id="view-reason" />
              </ActionForm>
            </DetailsPanel>
          )}
        </Section>

        <Section title="Plan">
          <p className="text-slate-900">
            {plan.name}, {sub.interval}
            {sub.customPrice && `, agreed price ${formatCurrency(sub.customPrice)}`}
            {sub.isFree && ", free of charge"}
          </p>
          <p>
            {sub.isFree
              ? "Never gets an invoice."
              : sub.paidUntil
                ? `Paid until ${formatLastDay(sub.paidUntil)}${sub.cancelledAt ? ", cancelled" : ""}${sub.autopayToken ? ", pays automatically" : ""}`
                : `Trial until ${formatLastDay(sub.trialEndsOn)}`}
          </p>
          {sub.billingName && (
            <p>
              Invoice to: {sub.billingName}, {sub.billingEmail}, {sub.billingState && STATES[sub.billingState]}
              {sub.billingGstin && `, ${sub.billingGstin}`}
            </p>
          )}
          {may("sell") && !sub.isFree && !sub.paidUntil && (
            <DetailsPanel label="Change the end of the trial">
              <ActionForm action={trialAction.bind(null, id)} submit="Save" size="sm">
                <FormField label="First day without trial" htmlFor="day">
                  <Input id="day" name="day" type="date" defaultValue={sub.trialEndsOn} required className="w-44" />
                </FormField>
                <Reason id="trial-reason" />
              </ActionForm>
            </DetailsPanel>
          )}
          {may("billing") && (
            <>
              {!sub.isFree && (
                <DetailsPanel label="Agree a plan and price">
                  <ActionForm action={priceAction.bind(null, id)} submit="Save" size="sm" successMessage="Saved">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <FormField label="Plan" htmlFor="planId">
                        <Select id="planId" name="planId" defaultValue={sub.planId}>
                          {plans.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </Select>
                      </FormField>
                      <FormField label="Paid" htmlFor="interval">
                        <Select id="interval" name="interval" defaultValue={sub.interval}>
                          <option value="monthly">monthly</option>
                          <option value="yearly">yearly</option>
                        </Select>
                      </FormField>
                      <FormField label="Price before GST" htmlFor="price">
                        <Input id="price" name="price" inputMode="decimal" defaultValue={sub.customPrice ?? ""} placeholder="list price" />
                      </FormField>
                    </div>
                    <p>The plan changes now, the price counts from the next invoice.</p>
                  </ActionForm>
                </DetailsPanel>
              )}
              {MODULES.map((module) => (
                <DetailsPanel key={module} label={`${MODULE_LABELS[module]}: ${account.modules.includes(module) ? "on" : "off"}`}>
                  <ActionForm action={moduleAction.bind(null, id)} submit="Save" size="sm" successMessage="Saved">
                    <input type="hidden" name="module" value={module} />
                    <Select name="state" aria-label="Setting" defaultValue="plan" className="w-52">
                      <option value="plan">As in the plan</option>
                      <option value="on">Always on</option>
                      <option value="off">Always off</option>
                    </Select>
                  </ActionForm>
                </DetailsPanel>
              ))}
              <ActionForm
                action={freeAction.bind(null, id, !sub.isFree)}
                submit={sub.isFree ? "End free use" : "Make free of charge"}
                variant="outline"
                size="sm"
                confirm={sub.isFree ? "End the free use? A new trial starts today." : "Make this restaurant free of charge? Open invoices are cancelled."}
              />
            </>
          )}
        </Section>

        <Section title="Papers and approval">
          {papers.length === 0 && <p>No papers uploaded yet.</p>}
          {papers.map((paper) => (
            <div key={paper.id} className="rounded-[var(--radius-md)] border border-slate-200 p-3">
              <p>
                <a href={`/files/documents/${paper.id}`} target="_blank" className="font-medium text-accent">
                  {DOCUMENT_LABELS[paper.kind]}
                </a>{" "}
                {paper.number}, {PAPER[paper.status]}
                {paper.expiresOn && `, valid until ${formatDay(paper.expiresOn)}`}
                {paper.note && `. ${paper.note}`}
              </p>
              {may("sell") && paper.status === "waiting" && (
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <ActionForm action={checkDocumentAction.bind(null, paper.id, true)} submit="Accept" size="sm">
                    <input type="hidden" name="note" value="" />
                  </ActionForm>
                  <ActionForm action={checkDocumentAction.bind(null, paper.id, false)} submit="Refuse" size="sm" variant="outline">
                    <Input name="note" placeholder="Reason for the restaurant" aria-label="Reason" required minLength={3} />
                  </ActionForm>
                </div>
              )}
            </div>
          ))}
          {may("manage") && !tenant.closedAt && (
            <>
              {tenant.approval !== "approved" && (
                <ActionForm action={reviewAction.bind(null, id, true)} submit="Approve the restaurant" size="sm">
                  <input type="hidden" name="note" value="" />
                </ActionForm>
              )}
              {tenant.approval === "applied" && (
                <DetailsPanel label="Refuse the restaurant">
                  <ActionForm action={reviewAction.bind(null, id, false)} submit="Refuse and switch off" size="sm" variant="destructive">
                    <FormField label="Reason (the restaurant reads it)" htmlFor="refuse-note">
                      <Input id="refuse-note" name="note" required minLength={3} maxLength={300} />
                    </FormField>
                  </ActionForm>
                </DetailsPanel>
              )}
            </>
          )}
        </Section>

        <Section title="Invoices">
          {invoices.length === 0 && <p>None yet.</p>}
          {invoices.map((invoice) => (
            <div key={invoice.id} className="rounded-[var(--radius-md)] border border-slate-200 p-3">
              <p className="flex flex-wrap justify-between gap-2">
                {may("billing") ? (
                  <Link href={`/admin/invoices/${invoice.id}`} className="font-medium text-accent">
                    {invoice.number ?? "Not paid yet"}
                  </Link>
                ) : (
                  <span>{invoice.number ?? "Not paid yet"}</span>
                )}
                <span>
                  {invoice.planName}, {formatCurrency(invoice.total)}, {invoice.status === "void" ? "cancelled" : invoice.status}
                </span>
              </p>
              {invoice.lastError && <p className="text-red-700">{invoice.lastError}</p>}
              {may("billing") && invoice.status === "open" && (
                <div className="mt-2 flex flex-col gap-2">
                  <DetailsPanel label="Record a bank payment">
                    <ActionForm action={recordPaymentAction.bind(null, id, invoice.id)} submit={`${formatCurrency(invoice.total)} received`} size="sm">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Select name="method" aria-label="How" defaultValue="bank">
                          <option value="bank">Bank transfer</option>
                          <option value="upi">UPI</option>
                          <option value="cheque">Cheque</option>
                          <option value="cash">Cash</option>
                        </Select>
                        <Input name="reference" placeholder="Reference number" aria-label="Reference" required minLength={3} />
                      </div>
                    </ActionForm>
                  </DetailsPanel>
                  <ActionForm action={cancelInvoiceAction.bind(null, id, invoice.id)} submit="Cancel this invoice" size="sm" variant="ghost" confirm="Cancel this unpaid invoice?" />
                </div>
              )}
              {may("billing") && invoice.status === "paid" && (
                <div className="mt-2">
                  <DetailsPanel label="Refund">
                    <ActionForm
                      action={refundAction.bind(null, id, invoice.id)}
                      submit={`Refund ${formatCurrency(invoice.total)}`}
                      size="sm"
                      variant="destructive"
                      confirm="Refund this invoice in full? The days it paid for end too."
                    >
                      <p>
                        {invoice.method === "razorpay"
                          ? "Razorpay sends the money back. A credit note is made."
                          : "Send the money back yourself first. This makes the credit note."}
                      </p>
                      <Reason id={`refund-${invoice.id}`} />
                    </ActionForm>
                  </DetailsPanel>
                </div>
              )}
            </div>
          ))}
        </Section>

        {may("support") && (
          <Section title="Questions">
            {tickets.length === 0 && <p>None.</p>}
            {tickets.map(({ ticket }) => (
              <p key={ticket.id} className="flex flex-wrap justify-between gap-2">
                <Link href={`/admin/tickets/${ticket.id}`} className="font-medium text-accent">
                  #{ticket.number} {ticket.subject}
                </Link>
                <TicketStatus ticket={ticket} forPlatform />
              </p>
            ))}
          </Section>
        )}

        <Section title="History">
          {history.length === 0 && <p>Nothing changed by us yet.</p>}
          <ul className="flex flex-col gap-2">
            {history.map(({ log, userName, userEmail }) => (
              <li key={log.id}>
                <p className="text-xs text-slate-500">
                  {formatDateTime(log.createdAt)}, {userName ?? userEmail ?? "by itself"}
                </p>
                <p className="break-words">{log.summary}</p>
              </li>
            ))}
          </ul>
        </Section>

        {may("manage") && (
          <Section title="Switch off">
            {switchedOff ? (
              <ActionForm action={reopenAction.bind(null, id)} submit="Open again" size="sm" />
            ) : (
              <DetailsPanel label="Suspend">
                <ActionForm action={suspendAction.bind(null, id)} submit="Suspend" size="sm" variant="destructive">
                  <p>Nobody can use it, and guests cannot see the menu. The team reads your reason.</p>
                  <Reason id="suspend-reason" />
                </ActionForm>
              </DetailsPanel>
            )}
            {!tenant.closedAt && (
              <DetailsPanel label="Close for good">
                <ActionForm
                  action={closeAction.bind(null, id)}
                  submit="Close the restaurant"
                  size="sm"
                  variant="destructive"
                  confirm={`Close ${tenant.name}? Nothing is deleted, but nobody can use it any more.`}
                >
                  <p>For restaurants that leave. Bills are kept, because the law asks for them for years.</p>
                  <Reason id="close-reason" />
                </ActionForm>
              </DetailsPanel>
            )}
          </Section>
        )}
      </div>
    </div>
  );
}
