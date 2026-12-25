import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { saveProductLinksAction } from "@/app/[tenantSlug]/staff/suppliers/actions";
import { ActionForm } from "@/components/ui/action-form";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { db } from "@/db";
import { getMaterialUnits } from "@/db/queries/materials";
import { getSupplier } from "@/db/queries/purchases";
import { getConnection, getConnectionProducts } from "@/db/queries/supplier-connections";
import { formatCurrency } from "@/lib/format";
import { can } from "@/lib/permissions";
import { formatQuantity, relatedUnits } from "@/lib/stock";
import { requirePermission } from "@/lib/tenant-context";
import { isUuid } from "@/lib/utils";

/** The supplier's products next to the restaurant's own materials, so an order can fill in pack and price. */
export default async function SupplierProductsPage({ params }: { params: Promise<{ tenantSlug: string; supplierId: string }> }) {
  const { tenantSlug, supplierId } = await params;
  const { tenant, role, outlet } = await requirePermission(tenantSlug, "viewStock");
  const found = isUuid(supplierId) ? await getSupplier(tenant.id, supplierId) : null;
  if (!found) notFound();
  const back = `/${tenantSlug}/staff/suppliers/${supplierId}`;
  const { current } = await getConnection(tenant.id, supplierId);
  if (current?.connection.status !== "active") redirect(back);
  const [products, materials] = await Promise.all([getConnectionProducts(current.connection.id), getMaterialUnits(db, tenant.id)]);
  const canManage = can(role, "manageStock");

  const rows = products.map(({ product, privatePrice, materialId, material }) => (
    <label key={product.id} className="grid gap-2 border-b border-slate-100 pb-3 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)] sm:items-center">
      <span>
        <span className="font-medium text-slate-900">{product.name}</span>
        {product.code && <span className="text-slate-500"> · {product.code}</span>}
        <span className="block text-slate-500">
          {product.pack === product.unit ? `per ${product.unit}` : `${product.pack} of ${formatQuantity(product.size, product.unit)}`} ·{" "}
          {formatCurrency(privatePrice ?? product.price, tenant.currency)}
          {privatePrice !== null && privatePrice !== product.price && ` (normal price ${formatCurrency(product.price, tenant.currency)})`}
        </span>
      </span>
      {canManage ? (
        <Select name={`material:${product.id}`} defaultValue={materialId ?? ""} aria-label={`Your material for ${product.name}`}>
          <option value="">Not linked</option>
          <option value="new">Add as a new material</option>
          {materials
            // Only what can be counted in the same kind of unit; a linked material stays visible even when switched off.
            .filter((m) => relatedUnits(m.unit).some((u) => u.name === product.unit))
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          {materialId && !materials.some((m) => m.id === materialId) && <option value={materialId}>{material}</option>}
        </Select>
      ) : (
        <span>{material ?? "Not linked"}</span>
      )}
    </label>
  ));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Products of ${found.supplier.name}`}
        description="Say which of your materials each product is. Orders then fill in the pack and your agreed price."
        actions={
          <Link href={back} className={buttonVariants("outline", "sm")}>
            Back to the supplier
          </Link>
        }
      />
      {products.length === 0 ? (
        <EmptyState title="No products yet" description="The supplier has not added products. You can still order: they see the names you use." />
      ) : canManage ? (
        <ActionForm
          action={saveProductLinksAction.bind(null, tenantSlug, outlet.id, supplierId)}
          submit="Save"
          successMessage="Saved"
          className="max-w-3xl"
        >
          {/* A saved list shows new materials and links, so the form starts again from them. */}
          <div key={products.map((p) => p.materialId).join()} className="contents">
            {rows}
          </div>
        </ActionForm>
      ) : (
        <div className="flex max-w-3xl flex-col gap-3">{rows}</div>
      )}
    </div>
  );
}
