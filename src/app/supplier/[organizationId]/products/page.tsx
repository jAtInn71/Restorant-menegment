import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getProducts } from "@/db/queries/supplier-organizations";
import { formatCurrency } from "@/lib/format";
import { formatQuantity } from "@/lib/stock";
import { requireSupplierAccess } from "@/lib/supplier-context";

export default async function ProductsPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organization, role, base } = await requireSupplierAccess((await params).organizationId);
  const products = await getProducts(organization.id);
  const owner = role === "owner";
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Products"
        description="Connected restaurants see these. A price for one restaurant only is set on the page of that restaurant."
        actions={
          owner && (
            <Link href={`${base}/products/new`} className={buttonVariants("primary", "sm")}>
              Add product
            </Link>
          )
        }
      />
      {products.length === 0 ? (
        <EmptyState title="No products yet" description="Add what you sell, with its pack and price." />
      ) : (
        <DataTable
          rowKey={(p) => p.id}
          rows={products}
          columns={[
            {
              header: "Product",
              cell: (p) => (
                <>
                  {owner ? (
                    <Link href={`${base}/products/${p.id}`} className="font-medium text-accent hover:underline">
                      {p.name}
                    </Link>
                  ) : (
                    p.name
                  )}
                  {!p.isActive && <span className="text-slate-500"> (not sold now)</span>}
                </>
              ),
            },
            { header: "Code", cell: (p) => p.code ?? "—" },
            { header: "Category", cell: (p) => p.category ?? "—" },
            { header: "Pack", cell: (p) => (p.pack === p.unit ? p.unit : `${p.pack} of ${formatQuantity(p.size, p.unit)}`) },
            { header: "Price with GST", cell: (p) => formatCurrency(p.price) },
            { header: "GST", cell: (p) => `${Number((Number(p.gstRate) * 100).toFixed(2))}%` },
          ]}
        />
      )}
    </div>
  );
}
