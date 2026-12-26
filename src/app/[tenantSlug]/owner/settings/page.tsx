import { requirePermission } from "@/lib/tenant-context";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { SettingsForm } from "@/app/[tenantSlug]/owner/settings/settings-form";
import { DEFAULT_BRAND_COLOR } from "@/lib/utils";

export default async function SettingsPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant } = await requirePermission(tenantSlug, "administer");

  // Node still lists India under its old name, Asia/Calcutta.
  const timeZones = new Set(Intl.supportedValuesOf("timeZone").filter((tz) => tz !== "Asia/Calcutta"));
  timeZones.add("Asia/Kolkata").add(tenant.timezone);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Settings" description="For the whole restaurant. Each outlet has its own address, GSTIN and bill letters under Outlets." />
      <Card className="max-w-xl">
        <CardContent className="pt-5">
          <SettingsForm
            tenantSlug={tenantSlug}
            timeZones={[...timeZones].sort()}
            initial={{
              name: tenant.name,
              address: tenant.address ?? "",
              phone: tenant.phone ?? "",
              brandColor: tenant.brandColor || DEFAULT_BRAND_COLOR,
              taxPercent: String(Number((Number(tenant.taxRate) * 100).toFixed(2))),
              timezone: tenant.timezone,
              legalName: tenant.legalName ?? "",
              billFooter: tenant.billFooter ?? "",
              cashierDiscountLimit: String(tenant.cashierDiscountLimit),
              managerPurchaseLimit: String(Number(tenant.managerPurchaseLimit)),
              pricesIncludeTax: tenant.pricesIncludeTax,
              roundOff: tenant.roundOff,
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
