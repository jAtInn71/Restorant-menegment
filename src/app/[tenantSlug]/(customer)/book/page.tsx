import { bookAction } from "@/app/[tenantSlug]/(customer)/book/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { getOutlets } from "@/db/queries/outlets";
import { BOOKING_DAYS_AHEAD, getBookingSlots } from "@/db/queries/reservations";
import { getUser } from "@/db/queries/users";
import { businessDate } from "@/db/tx";
import { addDays, isDay } from "@/lib/day";
import { formatDate } from "@/lib/format";
import { getText } from "@/lib/language";
import { getTenantAccount, getTenantContext } from "@/lib/tenant-context";

export default async function BookPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ day?: string; people?: string; outlet?: string }>;
}) {
  const [{ tenantSlug }, wanted] = [await params, await searchParams];
  const { tenant, userId } = await getTenantContext(tenantSlug);
  if (!tenant) return null;
  const { t, locale } = await getText();
  const outlets = (await getOutlets(tenant.id, { onlyActive: true })).filter((o) => o.takesBookings);
  if (outlets.length === 0 || !(await getTenantAccount(tenant.id)).canChange) {
    return <EmptyState title={t("No online bookings right now")} description={tenant.phone ? t("Please call {phone}.", { phone: tenant.phone }) : t("Please ask the restaurant.")} />;
  }

  const today = businessDate(tenant.timezone);
  const last = addDays(today, BOOKING_DAYS_AHEAD);
  const day = isDay(wanted.day) && wanted.day >= today && wanted.day <= last ? wanted.day : today;
  const people = Math.min(Math.max(Math.trunc(Number(wanted.people)) || 2, 1), 100);
  const outlet = outlets.find((o) => o.id === wanted.outlet) ?? outlets[0];
  const [slots, user] = await Promise.all([getBookingSlots(outlet, tenant.timezone, day, people), userId ? getUser(userId) : null]);
  const full = slots.length > 0 && slots.every((s) => !s.free);

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
      <PageHeader title={t("Book a table")} description={[outlet.name, outlet.address].filter(Boolean).join(", ")} />
      <form className="flex flex-wrap items-end gap-3">
        {outlets.length > 1 && (
          <div className="w-full">
            <FormField label={t("Outlet")} htmlFor="outlet">
              <Select id="outlet" name="outlet" defaultValue={outlet.id}>
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {[o.name, o.address].filter(Boolean).join(", ")}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
        )}
        <FormField label={t("Day")} htmlFor="day">
          <Input id="day" name="day" type="date" min={today} max={last} defaultValue={day} required />
        </FormField>
        <FormField label={t("People")} htmlFor="people">
          <Input id="people" name="people" type="number" min={1} max={100} defaultValue={people} required className="w-24" />
        </FormField>
        <Button type="submit" variant="outline">
          {t("Show times")}
        </Button>
      </form>
      {slots.length === 0 ? (
        <EmptyState title={t("No more times on this day")} description={t("Please choose another day.")} />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>
              {formatDate(`${day}T12:00:00Z`, { weekday: "long", year: undefined }, locale)}, {people === 1 ? t("1 person") : t("{people} people", { people })}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {/* A new day or number of people starts the form again, so an old time is never sent along. */}
            <ActionForm key={`${outlet.id} ${day} ${people}`} action={bookAction.bind(null, tenantSlug, outlet.id)} submit={t("Book")}>
              <input type="hidden" name="day" value={day} />
              <input type="hidden" name="partySize" value={people} />
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-slate-700">{t("Time")}</legend>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {slots.map(({ time, free }) => (
                    <label
                      key={time}
                      className="flex cursor-pointer flex-col items-center rounded-[var(--radius-md)] border border-slate-300 py-2 text-sm has-checked:border-accent has-checked:bg-accent has-checked:text-accent-foreground has-focus-visible:ring-2"
                    >
                      <input type="radio" name="time" value={time} required className="sr-only" />
                      {time}
                      {!free && <span className="text-xs opacity-80">{t("Waiting list")}</span>}
                    </label>
                  ))}
                </div>
              </fieldset>
              {full && (
                <p className="text-sm text-amber-800">
                  {t("We have no free table for {people} on this day. You can go on the waiting list, or call us.", { people })} {tenant.phone}
                </p>
              )}
              <FormField label={t("Your name")} htmlFor="guestName">
                <Input id="guestName" name="guestName" required maxLength={80} autoComplete="name" defaultValue={user?.name ?? ""} />
              </FormField>
              <FormField label={t("Phone number")} htmlFor="guestPhone">
                <Input id="guestPhone" name="guestPhone" type="tel" required autoComplete="tel-national" placeholder="9876543210" defaultValue={user?.phone ?? ""} />
              </FormField>
              <FormField label={t("Anything we should know? (optional)")} htmlFor="note">
                <Input id="note" name="note" maxLength={200} placeholder={t("Birthday, high chair")} />
              </FormField>
            </ActionForm>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
