import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { getPlatformAudit } from "@/db/queries/platform";
import { formatDateTime } from "@/lib/format";
import { requirePlatform } from "@/lib/platform-context";

const show = (value: unknown) =>
  value === null || value === undefined
    ? "nothing"
    : typeof value === "object"
      ? Object.entries(value).map(([k, v]) => `${k}: ${v === null ? "nothing" : typeof v === "object" ? JSON.stringify(v) : v}`).join(", ")
      : String(value);

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ before?: string }> }) {
  await requirePlatform("manage");
  const { before } = await searchParams;
  const from = before && !Number.isNaN(Date.parse(before)) ? new Date(before) : undefined;
  const rows = await getPlatformAudit({ limit: 50, before: from });
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="History" description="Everything our own staff changed. Nobody can edit or delete it here." />
      <DataTable
        rowKey={(r) => r.log.id}
        rows={rows}
        columns={[
          { header: "When", cell: (r) => <span className="whitespace-nowrap">{formatDateTime(r.log.createdAt)}</span> },
          { header: "Who", cell: (r) => r.userName ?? r.userEmail ?? "By itself" },
          { header: "Restaurant", cell: (r) => r.tenantName ?? "" },
          {
            header: "What",
            className: "min-w-72 break-words",
            cell: ({ log }) => (
              <>
                {log.summary}
                {(log.before !== null || log.after !== null) && (
                  <p className="text-xs text-slate-500">
                    Before: {show(log.before)}. After: {show(log.after)}
                  </p>
                )}
              </>
            ),
          },
        ]}
      />
      {rows.length === 50 && (
        <Link
          href={`/admin/audit?before=${encodeURIComponent(rows[49].log.createdAt.toISOString())}`}
          className={buttonVariants("outline", "sm", "self-start")}
        >
          Older
        </Link>
      )}
    </div>
  );
}
