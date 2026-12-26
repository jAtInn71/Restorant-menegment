import { tableLabel } from "@/lib/order-label";
import Link from "next/link";
import {
  giveTableAction,
  moveBookingAction,
  saveBookingRulesAction,
  takeBookingAction,
} from "@/app/[tenantSlug]/staff/bookings/actions";
import { AutoRefresh } from "@/components/auto-refresh";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { DetailsPanel } from "@/components/ui/details-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { getBookingsOfDay, type BookingMove } from "@/db/queries/reservations";
import { getTables } from "@/db/queries/tables";
import { businessDate } from "@/db/tx";
import { addDays, clockTime, isDay } from "@/lib/day";
import { formatDate } from "@/lib/format";
import { siteUrl } from "@/lib/mail";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/tenant-context";

const STATUS = {
  waiting: { text: "Waiting list", color: "bg-amber-100 text-amber-800" },
  booked: { text: "Booked", color: "bg-blue-100 text-blue-800" },
  seated: { text: "Here", color: "bg-emerald-100 text-emerald-800" },
  finished: { text: "Left", color: "bg-slate-100 text-slate-600" },
  cancelled: { text: "Cancelled", color: "bg-slate-100 text-slate-600" },
  no_show: { text: "Did not come", color: "bg-red-100 text-red-800" },
};

export default async function BookingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ day?: string }>;
}) {
  const [{ tenantSlug }, query] = [await params, await searchParams];
  const { tenant, role, outlet } = await requirePermission(tenantSlug, "bookings");
  const today = businessDate(tenant.timezone);
  const day = isDay(query.day) ? query.day : today;
  const [bookings, tables] = await Promise.all([getBookingsOfDay(outlet.id, tenant.timezone, day), getTables(tenant.id, outlet.id)]);
  const base = `/${tenantSlug}/staff`;
  const people = bookings.filter((b) => ["booked", "seated", "finished"].includes(b.booking.status)).reduce((sum, b) => sum + b.booking.partySize, 0);

  const move = (id: string, to: BookingMove, submit: string, variant: "primary" | "outline" | "ghost" = "outline", confirm?: string) => (
    <ActionForm action={moveBookingAction.bind(null, tenantSlug, outlet.id, id, to)} submit={submit} variant={variant} size="sm" confirm={confirm} />
  );

  return (
    <div className="flex flex-col gap-6">
      <AutoRefresh />
      <PageHeader
        title="Bookings"
        description={`${outlet.name}, ${formatDate(`${day}T12:00:00Z`, { weekday: "long" })}. ${people} people expected.`}
      />
      <form className="flex flex-wrap items-end gap-2">
        <Link href={`${base}/bookings?day=${addDays(day, -1)}`} className={buttonVariants("outline", "md")}>
          Day before
        </Link>
        <Input key={day} name="day" type="date" defaultValue={day} aria-label="Day" className="w-44" />
        <Button type="submit" variant="outline">
          Show
        </Button>
        <Link href={`${base}/bookings?day=${addDays(day, 1)}`} className={buttonVariants("outline", "md")}>
          Day after
        </Link>
        {day !== today && (
          <Link href={`${base}/bookings`} className={buttonVariants("ghost", "md")}>
            Today
          </Link>
        )}
      </form>

      <div className="grid items-start gap-4 lg:grid-cols-[2fr_1fr]">
        <section aria-label="Bookings of this day" className="flex flex-col gap-3">
          {bookings.length === 0 && <EmptyState title="No bookings on this day" />}
          {bookings.map(({ booking: b, tableName }) => (
            <article key={b.id} className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-slate-200 bg-white p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  {clockTime(b.startsAt, tenant.timezone)} {b.guestName}
                </h2>
                <Badge className={STATUS[b.status].color}>{STATUS[b.status].text}</Badge>
                {b.source === "online" && <Badge className="bg-violet-100 text-violet-800">Online</Badge>}
              </div>
              <p className="text-slate-600">
                {b.partySize} people{tableName && `, ${tableLabel(tableName)}`},{" "}
                <a href={`tel:+91${b.guestPhone}`} className="text-accent underline">
                  {b.guestPhone}
                </a>
                {b.note && <span className="block font-medium text-amber-800">{b.note}</span>}
              </p>
              {(b.status === "waiting" || b.status === "booked") && (
                <div className="flex flex-wrap items-start gap-2">
                  {b.status === "booked" && move(b.id, "seated", "They are here", "primary")}
                  <ActionForm
                    key={b.tableId ?? "none"}
                    action={giveTableAction.bind(null, tenantSlug, outlet.id, b.id)}
                    submit={b.status === "waiting" ? "Give table" : "Change table"}
                    variant="outline"
                    size="sm"
                    className="flex-row flex-wrap items-center"
                  >
                    <Select name="tableId" defaultValue={b.tableId ?? ""} aria-label="Table" required className="h-8 w-40">
                      <option value="" disabled>
                        Choose
                      </option>
                      {tables.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} (seats {t.capacity})
                        </option>
                      ))}
                    </Select>
                  </ActionForm>
                  {b.status === "booked" && move(b.id, "no_show", "Did not come", "ghost", "Mark that these guests did not come? Their table becomes free.")}
                  {move(b.id, "cancelled", "Cancel", "ghost", "Cancel this booking? The guest gets a message.")}
                </div>
              )}
              {b.status === "seated" && (
                <div className="flex flex-wrap gap-2">
                  {b.tableId && (
                    <Link href={`${base}/new?table=${b.tableId}`} className={buttonVariants("primary", "sm")}>
                      Take the order
                    </Link>
                  )}
                  {move(b.id, "finished", "They left")}
                </div>
              )}
            </article>
          ))}
        </section>

        <aside className="flex flex-col gap-3">
          <DetailsPanel label="New booking by phone" open={bookings.length === 0}>
            <ActionForm key={day} action={takeBookingAction.bind(null, tenantSlug, outlet.id)} submit="Book" successMessage="Saved">
              <div className="grid grid-cols-2 gap-3">
                <FormField label="Day" htmlFor="new-day">
                  <Input id="new-day" name="day" type="date" min={today} defaultValue={day < today ? today : day} required />
                </FormField>
                <FormField label="Time" htmlFor="new-time">
                  <Input id="new-time" name="time" type="time" defaultValue="19:30" required />
                </FormField>
              </div>
              <FormField label="People" htmlFor="new-people">
                <Input id="new-people" name="partySize" type="number" min={1} max={100} defaultValue={2} required />
              </FormField>
              <FormField label="Name" htmlFor="new-name">
                <Input id="new-name" name="guestName" required maxLength={80} />
              </FormField>
              <FormField label="Phone" htmlFor="new-phone">
                <Input id="new-phone" name="guestPhone" type="tel" required />
              </FormField>
              <FormField label="Note (optional)" htmlFor="new-note">
                <Input id="new-note" name="note" maxLength={200} />
              </FormField>
              <p className="text-xs text-slate-500">We take the smallest free table that fits. If none is free, the guest goes on the waiting list.</p>
            </ActionForm>
          </DetailsPanel>
          {can(role, "delivery") && (
            <DetailsPanel label={`Online booking: ${outlet.takesBookings ? "on" : "off"}`}>
              <ActionForm action={saveBookingRulesAction.bind(null, tenantSlug, outlet.id)} submit="Save" successMessage="Saved">
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" name="takesBookings" defaultChecked={outlet.takesBookings} className="h-4 w-4" />
                  Guests can book on the web
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <FormField label="First time" htmlFor="bookingFrom">
                    <Input id="bookingFrom" name="bookingFrom" type="time" defaultValue={outlet.bookingFrom} required />
                  </FormField>
                  <FormField label="Last time" htmlFor="bookingTo">
                    <Input id="bookingTo" name="bookingTo" type="time" defaultValue={outlet.bookingTo} required />
                  </FormField>
                </div>
                <FormField label="A table is kept for (minutes)" htmlFor="bookingMinutes">
                  <Input id="bookingMinutes" name="bookingMinutes" type="number" min={30} max={360} step={15} defaultValue={outlet.bookingMinutes} required />
                </FormField>
                <p className="text-xs break-all text-slate-500">Your booking page: {siteUrl(`/${tenantSlug}/book`)}</p>
              </ActionForm>
            </DetailsPanel>
          )}
        </aside>
      </div>
    </div>
  );
}
