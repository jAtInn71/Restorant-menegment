import Link from "next/link";
import { notFound } from "next/navigation";
import { InvoicePaper } from "@/components/invoice-paper";
import { buttonVariants } from "@/components/ui/button";
import { PrintButton } from "@/components/ui/print-button";
import { getInvoice } from "@/db/queries/subscriptions";
import { requirePlatform } from "@/lib/platform-context";
import { isUuid } from "@/lib/utils";

export default async function InvoiceAdminPage({ params }: { params: Promise<{ invoiceId: string }> }) {
  await requirePlatform("billing");
  const { invoiceId } = await params;
  const invoice = isUuid(invoiceId) ? await getInvoice(invoiceId) : null;
  if (!invoice) notFound();
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2 print:hidden">
        <PrintButton />
        <Link href={`/admin/restaurants/${invoice.tenantId}`} className={buttonVariants("outline", "md")}>
          To the restaurant
        </Link>
      </div>
      <InvoicePaper invoice={invoice} />
    </div>
  );
}
