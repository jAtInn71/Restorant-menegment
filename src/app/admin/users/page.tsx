import Link from "next/link";
import {
  disableUserAction,
  logoutUserAction,
  platformRoleAction,
  resetTwoStepAction,
  sendResetAction,
} from "@/app/admin/actions";
import { Pager, pageFrom } from "@/components/pager";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DetailsPanel } from "@/components/ui/details-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { ADMIN_PAGE_SIZE, searchUsers } from "@/db/queries/admin";
import { formatDate } from "@/lib/format";
import { PLATFORM_ROLE_LABELS, PLATFORM_ROLES, platformCan } from "@/lib/platform";
import { requirePlatform } from "@/lib/platform-context";

export default async function UsersAdminPage({ searchParams }: { searchParams: Promise<{ q?: string; staff?: string; page?: string }> }) {
  const me = await requirePlatform("support");
  const params = await searchParams;
  const [q, staff, page] = [params.q?.trim().slice(0, 100), params.staff, pageFrom(params.page)];
  const { rows, total } = await searchUsers({ q, staffOnly: staff === "1", page });
  const manage = platformCan(me.role, "manage");

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <PageHeader title="People" description="Everyone with a login: guests, restaurant teams and our own staff." />
      <form className="flex flex-wrap items-center gap-3">
        <Input name="q" defaultValue={q} placeholder="Name, email or phone" aria-label="Search" className="w-64" />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="staff" value="1" defaultChecked={staff === "1"} className="h-4 w-4" />
          Only our own staff
        </label>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      {rows.length === 0 && <EmptyState title="Nobody found" />}
      {rows.map((user) => (
        <Card key={user.id} className="flex flex-col gap-3 p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium break-all">{user.email ?? user.phone}</p>
            {user.platformRole && <Badge className="bg-indigo-100 text-indigo-800">{PLATFORM_ROLE_LABELS[user.platformRole]}</Badge>}
            {user.disabledAt && <Badge className="bg-red-100 text-red-800">Switched off</Badge>}
            {!user.verified && user.email && <Badge className="bg-amber-100 text-amber-800">Email not confirmed</Badge>}
            {user.twoStep && <Badge className="bg-emerald-100 text-emerald-800">Two-step login</Badge>}
          </div>
          <p className="text-slate-600">
            {user.name && `${user.name}, `}since {formatDate(user.createdAt)}
            {user.restaurants.map((r) => (
              <span key={r.id}>
                {", "}
                <Link href={`/admin/restaurants/${r.id}`} className="text-accent">
                  {r.name}
                </Link>{" "}
                ({r.role})
              </span>
            ))}
          </p>
          {user.id !== me.id && (
            <DetailsPanel label="Help or change">
              <div className="flex flex-wrap items-start gap-3">
                <ActionForm action={sendResetAction.bind(null, user.id)} submit="Send a password link" size="sm" variant="outline" successMessage="Sent" />
                <ActionForm action={logoutUserAction.bind(null, user.id)} submit="Log out everywhere" size="sm" variant="outline" successMessage="Done" />
                {manage && user.twoStep && (
                  <ActionForm
                    action={resetTwoStepAction.bind(null, user.id)}
                    submit="Remove two-step login"
                    size="sm"
                    variant="outline"
                    confirm="Are you sure who is asking? After this the password alone is enough to log in."
                  />
                )}
                {manage && (
                  <ActionForm
                    action={disableUserAction.bind(null, user.id, !user.disabledAt)}
                    submit={user.disabledAt ? "Switch on again" : "Switch off"}
                    size="sm"
                    variant={user.disabledAt ? "outline" : "destructive"}
                    confirm={user.disabledAt ? undefined : `Switch off ${user.email ?? user.phone}? They are logged out at once.`}
                  />
                )}
                {manage && (
                  <ActionForm action={platformRoleAction.bind(null, user.id)} submit="Save role" size="sm" variant="outline" successMessage="Saved">
                    <Select name="role" defaultValue={user.platformRole ?? ""} aria-label="Role on our team" className="w-48">
                      <option value="">Not on our team</option>
                      {PLATFORM_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {PLATFORM_ROLE_LABELS[r]}
                        </option>
                      ))}
                    </Select>
                  </ActionForm>
                )}
              </div>
            </DetailsPanel>
          )}
        </Card>
      ))}
      <Pager path="/admin/users" page={page} size={ADMIN_PAGE_SIZE} total={total} query={{ q, staff }} />
    </div>
  );
}
