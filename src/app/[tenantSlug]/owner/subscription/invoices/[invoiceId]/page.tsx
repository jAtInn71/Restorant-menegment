import Link from "next/link";
import { notFound } from "next/navigation";
import { InvoicePaper } from "@/components/invoice-paper";
import { buttonVariants } from "@/components/ui/button";
import { PrintButton } from "@/components/ui/print-button";
import { getInvoice } from "@/db/queries/subscriptions";
import { requirePermission } from "@/lib/tenant-context";
import { isUuid } from "@/lib/utils";

export default async function InvoicePage({ params }: { params: Promise<{ tenantSlug: string; invoiceId: string }> }) {
  const { tenantSlug, invoiceId } = await params;
  const { tenant } = await requirePermission(tenantSlug, "administer");
  const invoice = isUuid(invoiceId) ? await getInvoice(invoiceId, tenant.id) : null;
  if (!invoice) notFound();
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2 print:hidden">
        <PrintButton />
        <Link href={`/${tenantSlug}/owner/subscription`} className={buttonVariants("outline", "md")}>
          Back
        </Link>
      </div>
      <InvoicePaper invoice={invoice} />
    </div>
  );
}
