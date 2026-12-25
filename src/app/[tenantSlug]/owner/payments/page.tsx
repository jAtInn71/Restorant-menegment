import { savePaymentAccountAction } from "@/app/[tenantSlug]/owner/payments/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { getPaymentAccount, guestPaymentMode } from "@/db/queries/guest-payments";
import { siteUrl } from "@/lib/mail";
import { requirePermission } from "@/lib/tenant-context";

export default async function OnlinePaymentPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant } = await requirePermission(tenantSlug, "administer");
  const [account, mode] = [await getPaymentAccount(tenant.id), await guestPaymentMode(tenant.id)];
  const testKeys = account?.keyId.startsWith("rzp_test_");

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <PageHeader
        title="Online payment"
        description="Guests pay by UPI or card on their phone. The money goes straight to your own Razorpay account, not to us."
      />
      <p>
        {mode === "razorpay" && !testKeys && <Badge className="bg-emerald-100 text-emerald-800">On</Badge>}
        {mode === "razorpay" && testKeys && <Badge className="bg-amber-100 text-amber-800">On with test keys: no real money</Badge>}
        {mode === "off" && <Badge className="bg-slate-100 text-slate-600">Off: guests pay at the counter or to the driver</Badge>}
        {mode === "test" && <Badge className="bg-amber-100 text-amber-800">Test mode on this computer: no real money</Badge>}
      </p>
      <Card>
        <CardHeader>
          <CardTitle>How to connect it</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm text-slate-700">
            <li>Open an account at razorpay.com in the name of your business. They check your PAN and bank details.</li>
            <li>In their dashboard open Account & Settings, then API Keys. Make a key and copy both parts into the form below.</li>
            <li>
              Open Webhooks there and add this address:
              <code className="mt-1 block rounded-[var(--radius-md)] bg-slate-100 p-2 text-xs break-all">
                {siteUrl(`/api/webhooks/razorpay/${tenant.id}`)}
              </code>
              Think of a long secret word, and enter it there and below. Choose these events: payment.captured, order.paid,
              refund.processed and refund.failed.
            </li>
          </ol>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Your Razorpay keys</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm
            action={savePaymentAccountAction.bind(null, tenantSlug)}
            submit="Check and save"
            successMessage="Razorpay accepted the keys. Saved"
          >
            <FormField label="Key id" htmlFor="keyId">
              <Input id="keyId" name="keyId" defaultValue={account?.keyId} placeholder="rzp_live_..." required autoComplete="off" />
            </FormField>
            <FormField label="Key secret" htmlFor="keySecret">
              <Input id="keySecret" name="keySecret" type="password" autoComplete="new-password" required={!account} placeholder={account ? "Saved. Leave empty to keep it" : ""} />
            </FormField>
            <FormField label="Webhook secret" htmlFor="webhookSecret">
              <Input id="webhookSecret" name="webhookSecret" type="password" autoComplete="new-password" required={!account} placeholder={account ? "Saved. Leave empty to keep it" : ""} />
            </FormField>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" name="enabled" defaultChecked={account?.enabled ?? true} className="h-4 w-4" />
              Guests can pay online now
            </label>
            <p className="text-xs text-slate-500">Both secrets are stored encrypted and are never shown again, not even to you.</p>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
