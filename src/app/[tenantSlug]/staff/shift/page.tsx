import { closeShiftAction, openShiftAction } from "@/app/[tenantSlug]/staff/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { db } from "@/db";
import { getOpenOrders } from "@/db/queries/orders";
import { getClosedShifts, getOpenShift, getShiftTotals } from "@/db/queries/shifts";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { fromPaise, toPaise } from "@/lib/money";
import { METHOD_LABELS } from "@/lib/order-label";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/tenant-context";

export default async function ShiftPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, role, userId, outlet } = await requirePermission(tenantSlug, "takePayment");
  const seesAll = can(role, "adjust");
  const open = await getOpenShift(outlet.id);
  const [totals, closed, openOrders] = await Promise.all([
    open ? getShiftTotals(db, open.shift.id) : null,
    getClosedShifts(outlet.id, { openedBy: seesAll ? undefined : userId }),
    getOpenOrders(outlet.id),
  ]);
  const money = (amount: string | number) => formatCurrency(amount, tenant.currency);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Cash shift"
        description={
          open
            ? `Opened ${formatDateTime(open.shift.openedAt, tenant.timezone)}${open.openedByName ? ` by ${open.openedByName}` : ""}`
            : `No shift is open at ${outlet.name}`
        }
      />

      {!open || !totals ? (
        <Card className="max-w-md">
          <CardHeader>
            <CardTitle>Open a shift</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm action={openShiftAction.bind(null, tenantSlug, outlet.id)} submit="Open shift">
              <FormField label="Cash in the drawer now" htmlFor="openingCash">
                <Input id="openingCash" name="openingCash" inputMode="decimal" placeholder="0" required />
              </FormField>
            </ActionForm>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Cashiers count first: they are told about a difference, not the answer. */}
          {seesAll && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <StatCard
                label="Cash that should be there"
                value={money(fromPaise(toPaise(open.shift.openingCash) + totals.cash))}
              />
              {(["cash", "upi", "card", "other"] as const).map((m) => (
                <StatCard key={m} label={`${METHOD_LABELS[m]} received`} value={money(fromPaise(totals[m]))} />
              ))}
            </div>
          )}
          <Card className="max-w-md">
            <CardHeader>
              <CardTitle>Close the shift</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {openOrders.length > 0 && (
                <p className="rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-800">
                  {openOrders.length} {openOrders.length === 1 ? "order is" : "orders are"} still open. You can close now;
                  later payments go to the next shift.
                </p>
              )}
              <ActionForm action={closeShiftAction.bind(null, tenantSlug, outlet.id)} submit="Close shift">
                <FormField label="Cash you counted in the drawer" htmlFor="countedCash">
                  <Input id="countedCash" name="countedCash" inputMode="decimal" required />
                </FormField>
                <FormField label="Note (needed if the cash does not match)" htmlFor="note">
                  <Input id="note" name="note" />
                </FormField>
              </ActionForm>
            </CardContent>
          </Card>
        </>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-slate-900">{seesAll ? "Past shifts" : "Your past shifts"}</h2>
        {closed.length === 0 ? (
          <p className="text-sm text-slate-500">None yet.</p>
        ) : (
          <DataTable
            rowKey={(s) => s.shift.id}
            rows={closed}
            columns={[
              { header: "Opened", cell: (s) => formatDateTime(s.shift.openedAt, tenant.timezone) },
              { header: "Closed", cell: (s) => formatDateTime(s.shift.closedAt!, tenant.timezone) },
              { header: "By", cell: (s) => s.openedByName ?? "—" },
              { header: "Expected", cell: (s) => money(s.shift.expectedCash!) },
              { header: "Counted", cell: (s) => money(s.shift.countedCash!) },
              {
                header: "Difference",
                cell: (s) => {
                  const diff = toPaise(s.shift.countedCash!) - toPaise(s.shift.expectedCash!);
                  return (
                    <span className={diff === 0 ? "text-emerald-700" : "font-semibold text-red-700"}>
                      {diff === 0 ? "Matches" : money(fromPaise(diff))}
                    </span>
                  );
                },
              },
              { header: "Note", cell: (s) => s.shift.note ?? "" },
            ]}
          />
        )}
      </section>
    </div>
  );
}
