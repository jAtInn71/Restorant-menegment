import { adjustPointsAction, saveRulesAction } from "@/app/[tenantSlug]/owner/loyalty/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { getLoyalGuests } from "@/db/queries/loyalty";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { requirePermission } from "@/lib/tenant-context";

const LIMIT = 100;

export default async function LoyaltyPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ phone?: string }>;
}) {
  const { tenantSlug } = await params;
  const phone = (await searchParams).phone?.replace(/\D/g, "").slice(0, 10);
  const { tenant } = await requirePermission(tenantSlug, "administer");
  const guests = await getLoyalGuests(tenant.id, { phone, limit: LIMIT });
  const back = tenant.loyaltyEarn * Number(tenant.loyaltyPointValue);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Loyalty points" description="Guests collect points with their phone number and use them as money off." />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Rules</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-4 text-sm text-slate-600">
              {tenant.loyaltyEarn > 0
                ? `Now: a guest who pays ₹100 gets ${tenant.loyaltyEarn} points, worth ${formatCurrency(back)}.`
                : "Now: no points are given."}
            </p>
            <ActionForm action={saveRulesAction.bind(null, tenantSlug)} submit="Save rules" successMessage="Saved">
              <FormField label="Points for every ₹100 paid (0 = off)" htmlFor="loyaltyEarn">
                <Input id="loyaltyEarn" name="loyaltyEarn" type="number" min={0} max={100} defaultValue={tenant.loyaltyEarn} required />
              </FormField>
              <FormField label="One point is worth (₹)" htmlFor="loyaltyPointValue">
                <Input id="loyaltyPointValue" name="loyaltyPointValue" inputMode="decimal" defaultValue={Number(tenant.loyaltyPointValue)} required />
              </FormField>
              <FormField label="Fewest points a guest can use at once" htmlFor="loyaltyMinPoints">
                <Input id="loyaltyMinPoints" name="loyaltyMinPoints" type="number" min={1} defaultValue={tenant.loyaltyMinPoints} required />
              </FormField>
            </ActionForm>
            <p className="mt-3 text-xs text-slate-500">
              New points count for orders started from now on. A new value of a point counts for all points at once, also old ones.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Give or take points by hand</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm action={adjustPointsAction.bind(null, tenantSlug)} submit="Save" successMessage="Saved">
              <FormField label="Phone number" htmlFor="phone">
                <Input id="phone" name="phone" inputMode="tel" required />
              </FormField>
              <FormField label="Points (write -50 to take 50 away)" htmlFor="points">
                <Input id="points" name="points" type="number" required />
              </FormField>
              <FormField label="Reason" htmlFor="note">
                <Input id="note" name="note" required />
              </FormField>
            </ActionForm>
          </CardContent>
        </Card>
      </div>
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900">Guests with points</h2>
          <form className="flex gap-2">
            <Input name="phone" inputMode="numeric" defaultValue={phone} placeholder="Phone number" aria-label="Search by phone number" className="w-44" />
            <Button type="submit" variant="outline">
              Search
            </Button>
          </form>
        </div>
        {guests.length === 0 ? (
          <p className="text-sm text-slate-500">{phone ? "No guest with this number." : "None yet."}</p>
        ) : (
          <DataTable
            rowKey={(g) => g.phone}
            rows={guests}
            columns={[
              { header: "Guest", cell: (g) => g.name ?? "—" },
              { header: "Phone", cell: (g) => g.phone },
              { header: "Points", cell: (g) => g.points },
              { header: "Worth", cell: (g) => formatCurrency(Math.max(g.points, 0) * Number(tenant.loyaltyPointValue), tenant.currency) },
              { header: "Orders", cell: (g) => g.orders },
              { header: "Last change", cell: (g) => formatDateTime(g.lastAt, tenant.timezone) },
            ]}
          />
        )}
        {guests.length === LIMIT && <p className="text-xs text-slate-500">The latest {LIMIT} guests are shown. Search for others by number.</p>}
      </section>
    </div>
  );
}
