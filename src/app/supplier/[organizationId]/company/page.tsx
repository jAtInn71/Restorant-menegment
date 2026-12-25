import { saveCompanyAction } from "@/app/supplier/[organizationId]/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { STATE_LIST } from "@/lib/states";
import { requireSupplierAccess } from "@/lib/supplier-context";

export default async function CompanyPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organization: company } = await requireSupplierAccess((await params).organizationId, "owner");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Company details" description="Connected restaurants see these, and they are printed on your papers" />
      <Card className="max-w-2xl">
        <CardContent className="pt-5">
          <ActionForm action={saveCompanyAction.bind(null, company.id)} submit="Save" successMessage="Saved">
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Company name" htmlFor="name">
                <Input id="name" name="name" defaultValue={company.name} required />
              </FormField>
              <FormField label="Registered name, if different" htmlFor="legalName">
                <Input id="legalName" name="legalName" defaultValue={company.legalName ?? ""} />
              </FormField>
              <FormField label="Email for orders" htmlFor="email">
                <Input id="email" name="email" type="email" defaultValue={company.email} required />
              </FormField>
              <FormField label="Phone" htmlFor="phone">
                <Input id="phone" name="phone" inputMode="tel" defaultValue={company.phone ?? ""} />
              </FormField>
              <FormField label="GSTIN (empty if you have none)" htmlFor="gstin">
                <Input id="gstin" name="gstin" defaultValue={company.gstin ?? ""} />
              </FormField>
              <FormField label="State" htmlFor="stateCode">
                <Select id="stateCode" name="stateCode" defaultValue={company.stateCode ?? ""}>
                  <option value="">Choose…</option>
                  {STATE_LIST.map(([code, name]) => (
                    <option key={code} value={code}>
                      {name}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>
            <FormField label="Address" htmlFor="address">
              <Textarea id="address" name="address" rows={2} defaultValue={company.address ?? ""} />
            </FormField>
            <FormField label="Where you deliver: areas or PIN codes, with a comma between them" htmlFor="deliveryAreas">
              <Textarea id="deliveryAreas" name="deliveryAreas" rows={2} defaultValue={company.deliveryAreas.join(", ")} placeholder="Indiranagar, Koramangala, 560038" />
            </FormField>
            <FormField label="How restaurants pay you: bank account or UPI, printed on invoices" htmlFor="paymentDetails">
              <Textarea id="paymentDetails" name="paymentDetails" rows={3} defaultValue={company.paymentDetails ?? ""} />
            </FormField>
            <FormField label="Start of your invoice numbers" htmlFor="invoicePrefix">
              <Input id="invoicePrefix" name="invoicePrefix" defaultValue={company.invoicePrefix} maxLength={4} required className="w-28" />
            </FormField>
            <p className="text-xs text-slate-500">
              Do you also write invoices somewhere else? Then use other letters here, so no number is used twice.
            </p>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
