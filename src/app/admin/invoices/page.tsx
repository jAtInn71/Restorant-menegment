import Link from "next/link";
import { Pager, pageFrom } from "@/components/pager";
import { buttonVariants } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { ADMIN_PAGE_SIZE, INVOICE_FILTERS, searchInvoices } from "@/db/queries/admin";
import { formatCurrency, formatDate, formatDay } from "@/lib/format";
import { requirePlatform } from "@/lib/platform-context";

const LABELS = { open: "To be paid", paid: "Paid", refunded: "Refunded", void: "Cancelled" };

export default async function InvoicesAdminPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  await requirePlatform("billing");
  const params = await searchParams;
  const page = pageFrom(params.page);
  const { rows, total } = await searchInvoices({ status: params.status, page });
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Invoices" />
      <nav aria-label="Filter" className="flex flex-wrap gap-2">
        {[undefined, ...INVOICE_FILTERS].map((status) => (
          <Link
            key={status ?? "all"}
            href={status ? `/admin/invoices?status=${status}` : "/admin/invoices"}
            className={buttonVariants(status === params.status ? "primary" : "outline", "sm")}
          >
            {status ? LABELS[status] : "All"}
          </Link>
        ))}
      </nav>
      <DataTable
        rowKey={(r) => r.invoice.id}
        rows={rows}
        columns={[
          {
            header: "Invoice",
            cell: ({ invoice }) => (
              <Link href={`/admin/invoices/${invoice.id}`} className="font-medium text-accent">
                {invoice.number ?? "No number yet"}
              </Link>
            ),
          },
          {
            header: "Restaurant",
            cell: ({ invoice, tenantName }) => (
              <Link href={`/admin/restaurants/${invoice.tenantId}`} className="text-accent">
                {tenantName}
              </Link>
            ),
          },
          { header: "Plan", cell: ({ invoice }) => `${invoice.planName}, ${invoice.interval}` },
          { header: "Total", cell: ({ invoice }) => formatCurrency(invoice.total) },
          { header: "Status", cell: ({ invoice }) => LABELS[invoice.status] },
          { header: "Date", cell: ({ invoice }) => (invoice.paidAt ? formatDate(invoice.paidAt) : `due ${formatDay(invoice.dueOn)}`) },
        ]}
      />
      <Pager path="/admin/invoices" page={page} size={ADMIN_PAGE_SIZE} total={total} query={{ status: params.status }} />
    </div>
  );
}
