import { revokeKeyAction } from "@/app/[tenantSlug]/owner/api/actions";
import { NewKey } from "@/app/[tenantSlug]/owner/api/new-key";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { getApiKeys } from "@/db/queries/api";
import { formatDateTime } from "@/lib/format";
import { siteUrl } from "@/lib/mail";
import { requirePermission } from "@/lib/tenant-context";

const READS = [
  ["outlets", "Your outlets and their ids"],
  ["menu", "Dishes, sizes, add-ons and prices"],
  ["orders?outlet=…&day=2026-12-31", "Orders of one day, without guest names and numbers"],
  ["bills?outlet=…&day=2026-12-31", "Bills of one day with their tax"],
  ["stock?outlet=…", "Materials and how much is left"],
];

export default async function ApiPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant } = await requirePermission(tenantSlug, "administer");
  const keys = await getApiKeys(tenant.id);
  const base = siteUrl("/api/v1");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="API" description="Lets your other programs, such as a website or a report tool, read from here. They cannot change anything." />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>New key</CardTitle>
          </CardHeader>
          <CardContent>
            <NewKey tenantSlug={tenantSlug} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>For your programmer</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <p className="text-slate-600">Send the key with every request:</p>
            <pre className="overflow-x-auto rounded-[var(--radius-md)] bg-slate-900 p-3 text-xs text-slate-100">{`curl -H "Authorization: Bearer resm_…" \\\n  ${base}/menu`}</pre>
            <ul className="flex flex-col gap-2">
              {READS.map(([path, text]) => (
                <li key={path}>
                  <code className="break-all text-slate-900">GET /api/v1/{path}</code>
                  <p className="text-slate-500">{text}</p>
                </li>
              ))}
            </ul>
            <p className="text-slate-500">At most 60 requests a minute per key. Amounts are text with two decimals.</p>
          </CardContent>
        </Card>
      </div>
      {keys.length > 0 && (
        <DataTable
          rowKey={(k) => k.key.id}
          rows={keys}
          columns={[
            { header: "For", cell: (k) => k.key.name },
            { header: "Starts with", cell: (k) => <code>{k.key.hint}…</code> },
            { header: "Made", cell: (k) => `${formatDateTime(k.key.createdAt, tenant.timezone)}${k.createdBy ? `, ${k.createdBy}` : ""}` },
            { header: "Last used", cell: (k) => (k.key.lastUsedAt ? formatDateTime(k.key.lastUsedAt, tenant.timezone) : "Never") },
            {
              header: "",
              cell: (k) =>
                k.key.revokedAt ? (
                  "Stopped"
                ) : (
                  <ActionForm
                    action={revokeKeyAction.bind(null, tenantSlug, k.key.id)}
                    submit="Stop"
                    variant="ghost"
                    size="sm"
                    confirm={`Stop the key for ${k.key.name}? That program can no longer read anything.`}
                  />
                ),
            },
          ]}
        />
      )}
    </div>
  );
}
