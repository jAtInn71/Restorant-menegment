import { EmployeeFields } from "@/app/[tenantSlug]/staff/salary/employee-fields";
import { saveEmployeeAction } from "@/app/[tenantSlug]/staff/people-actions";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { getFreeLogins } from "@/db/queries/attendance";
import { businessDate } from "@/db/tx";
import { requirePermission } from "@/lib/tenant-context";

export default async function NewEmployeePage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant, outlet } = await requirePermission(tenantSlug, "payroll");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Add a person" description={`Salary list of ${outlet.name}`} />
      <Card className="max-w-2xl">
        <CardContent className="p-5">
          <ActionForm action={saveEmployeeAction.bind(null, tenantSlug, outlet.id, null)} submit="Add person">
            <EmployeeFields logins={await getFreeLogins(tenant.id)} today={businessDate(tenant.timezone)} />
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
