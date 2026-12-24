import Link from "next/link";
import { Pager, pageFrom } from "@/components/pager";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { PAGE_SIZE, searchRestaurants } from "@/db/queries/restaurants";
import { ACCOUNT_STATUS } from "@/lib/account";
import { formatDate, formatDateTime, formatLastDay } from "@/lib/format";
import { requirePlatform } from "@/lib/platform-context";

export default async function RestaurantsAdminPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  await requirePlatform("view");
  const params = await searchParams;
  const [q, status, page] = [params.q?.trim().slice(0, 100), params.status, pageFrom(params.page)];
  const { rows, total } = await searchRestaurants({ q, status, page });

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Restaurants" />
      <form className="flex flex-wrap gap-2">
        <Input name="q" defaultValue={q} placeholder="Name, web address, phone or email" aria-label="Search" className="w-72" />
        <Select name="status" defaultValue={status ?? ""} aria-label="Status" className="w-44">
          <option value="">Every status</option>
          <option value="to_check">To check</option>
          {Object.entries(ACCOUNT_STATUS).map(([key, { label }]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      {rows.length === 0 ? (
        <EmptyState title="Nothing found" />
      ) : (
        <DataTable
          rowKey={(r) => r.tenant.id}
          rows={rows}
          columns={[
            {
              header: "Restaurant",
              cell: (r) => (
                <>
                  <Link href={`/admin/restaurants/${r.tenant.id}`} className="font-medium text-accent">
                    {r.tenant.name}
                  </Link>
                  <p className="text-xs text-slate-500">/{r.tenant.slug}</p>
                </>
              ),
            },
            {
              header: "Status",
              cell: (r) => (
                <div className="flex flex-wrap gap-1">
                  <Badge className={ACCOUNT_STATUS[r.status].tone}>{ACCOUNT_STATUS[r.status].label}</Badge>
                  {r.tenant.approval === "applied" && <Badge className="bg-amber-100 text-amber-800">To check</Badge>}
                </div>
              ),
            },
            { header: "Plan", cell: (r) => r.planName },
            { header: "Until", cell: (r) => (r.status === "trial" ? formatLastDay(r.trialEndsOn) : r.paidUntil ? formatLastDay(r.paidUntil) : "") },
            { header: "Last order", cell: (r) => (r.lastOrderAt ? formatDateTime(r.lastOrderAt) : "None") },
            { header: "Joined", cell: (r) => formatDate(r.tenant.createdAt) },
          ]}
        />
      )}
      <Pager path="/admin/restaurants" page={page} size={PAGE_SIZE} total={total} query={{ q, status }} />
    </div>
  );
}
