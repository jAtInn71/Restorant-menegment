import { tableLabel } from "@/lib/order-label";
import Link from "next/link";
import QRCode from "qrcode";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { PrintButton } from "@/components/ui/print-button";
import { getTables } from "@/db/queries/tables";
import { siteUrl } from "@/lib/mail";
import { requirePermission } from "@/lib/tenant-context";

/** One card per table, to print, cut out and put on the table. */
export default async function TableCodesPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, outlet } = await requirePermission(tenantSlug, "tables");
  const tables = await getTables(tenant.id, outlet.id);
  const base = siteUrl(`/${tenantSlug}/t/`);
  const cards = await Promise.all(
    tables.map(async ({ id, name, qrToken }) => ({ id, name, svg: await QRCode.toString(base + qrToken, { type: "svg", margin: 1 }) })),
  );
  const local = /\/\/(localhost|127\.)/.test(base);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 print:hidden">
        <PageHeader
          title="QR codes for the tables"
          description="Print this page, cut the cards out and put each on its own table. Guests scan it, see the menu and order for that table."
          actions={
            <>
              <Link href={`/${tenantSlug}/owner/tables`} className={buttonVariants("outline", "md")}>
                Back
              </Link>
              <PrintButton />
            </>
          }
        />
        {local && (
          <p className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-900">
            These codes lead to this computer ({new URL(base).host}), so a phone cannot open them. Print them from your live website.
          </p>
        )}
      </div>
      {cards.length === 0 && <EmptyState title="No tables yet" description="Add your tables first." />}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 print:grid-cols-3">
        {cards.map((card) => (
          <section
            key={card.id}
            aria-label={tableLabel(card.name)}
            className="flex break-inside-avoid flex-col items-center gap-2 rounded-[var(--radius-lg)] border border-dashed border-slate-400 bg-white p-4 text-center text-black"
          >
            <p className="font-semibold">{tenant.name}</p>
            <div className="w-full max-w-44" dangerouslySetInnerHTML={{ __html: card.svg }} />
            <p className="text-lg font-bold">{tableLabel(card.name)}</p>
            <p className="text-xs">Scan to see the menu and order</p>
          </section>
        ))}
      </div>
    </div>
  );
}
