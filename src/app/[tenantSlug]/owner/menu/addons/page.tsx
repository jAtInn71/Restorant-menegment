import Link from "next/link";
import { deleteGroup, saveGroup } from "@/app/[tenantSlug]/owner/menu/actions";
import { OptionRows } from "@/app/[tenantSlug]/owner/menu/option-rows";
import { ActionForm } from "@/components/ui/action-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { getModifierGroups, type ModifierGroup } from "@/db/queries/menu";
import { requirePermission } from "@/lib/tenant-context";

export default async function AddOnsPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const { tenant } = await requirePermission(tenantSlug, "menu");
  const groups = await getModifierGroups(tenant.id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Add-ons"
        description="Make a group once, such as Toppings, then tick it on each dish that offers it."
        actions={
          <Link href={`/${tenantSlug}/owner/menu`} className={buttonVariants("outline", "sm")}>
            Back to menu
          </Link>
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {groups.map((group) => (
          <Card key={group.id}>
            <CardHeader>
              <CardTitle>{group.name}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <ActionForm action={saveGroup.bind(null, tenantSlug, group.id)} submit="Save" successMessage="Saved">
                <GroupFields group={group} />
              </ActionForm>
              <ActionForm
                action={deleteGroup.bind(null, tenantSlug, group.id)}
                submit="Delete group"
                variant="ghost"
                size="sm"
                confirm={`Delete ${group.name}? It will be removed from every dish. Past orders keep it.`}
              />
            </CardContent>
          </Card>
        ))}
        <Card>
          <CardHeader>
            <CardTitle>New group</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm action={saveGroup.bind(null, tenantSlug, null)} submit="Add group">
              <GroupFields />
            </ActionForm>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function GroupFields({ group }: { group?: ModifierGroup }) {
  const id = (field: string) => `${field}-${group?.id ?? "new"}`;
  return (
    <>
      <FormField label="Group name" htmlFor={id("name")}>
        <Input id={id("name")} name="name" defaultValue={group?.name} placeholder="Toppings" required />
      </FormField>
      <div className="grid grid-cols-2 gap-3">
        <FormField label="Must choose at least" htmlFor={id("min")}>
          <Input id={id("min")} name="minSelect" type="number" min={0} max={30} defaultValue={group?.minSelect ?? 0} />
        </FormField>
        <FormField label="Can choose up to" htmlFor={id("max")}>
          <Input id={id("max")} name="maxSelect" type="number" min={1} max={30} defaultValue={group?.maxSelect ?? 1} />
        </FormField>
      </div>
      <p className="text-sm font-medium text-slate-700">Options and extra price</p>
      <OptionRows name="options" initial={group?.options ?? []} addLabel="Add an option" minRows={1} />
    </>
  );
}
