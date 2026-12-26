import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cancelBookingAction } from "@/app/[tenantSlug]/(customer)/book/actions";
import { AutoRefresh } from "@/components/auto-refresh";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getBooking } from "@/db/queries/reservations";
import { formatDateTime } from "@/lib/format";
import type { Text } from "@/lib/i18n";
import { getText } from "@/lib/language";
import { getTenantBySlug } from "@/lib/tenant-context";

export const metadata: Metadata = { robots: { index: false } };

const TITLES = {
  waiting: "You are on the waiting list",
  booked: "Your table is booked",
  seated: "Enjoy your meal",
  finished: "Thank you for your visit",
  cancelled: "This booking was cancelled",
  no_show: "This booking is over",
} satisfies Record<string, Text>;

export default async function BookingPage({ params }: { params: Promise<{ tenantSlug: string; bookingId: string }> }) {
  const { tenantSlug, bookingId } = await params;
  const tenant = await getTenantBySlug(tenantSlug);
  const found = tenant && (await getBooking(tenant.id, bookingId));
  if (!found) notFound();
  const { booking, outlet } = found;
  const { open } = await stillAhead(booking);
  const { t, locale } = await getText();
  const phone = outlet.phone ?? tenant.phone;

  return (
    <Card className="mx-auto w-full max-w-xl">
      {open && <AutoRefresh intervalMs={30000} />}
      <CardHeader>
        <CardTitle>{t(TITLES[booking.status])}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm text-slate-700">
        <p className="text-lg font-semibold text-slate-900">{formatDateTime(booking.startsAt, tenant.timezone, locale)}</p>
        <p>
          {booking.guestName}, {booking.partySize === 1 ? t("1 person") : t("{people} people", { people: booking.partySize })}
          <br />
          {[outlet.name, outlet.address].filter(Boolean).join(", ")}
          {booking.note && (
            <>
              <br />
              {booking.note}
            </>
          )}
        </p>
        {open && booking.status === "waiting" && <p>{t("There is no free table yet. If one becomes free, this page changes and we tell you. Please come only then.")}</p>}
        {open && (
          <ActionForm
            action={cancelBookingAction.bind(null, tenantSlug, booking.id)}
            submit={booking.status === "waiting" ? t("Leave the waiting list") : t("Cancel my booking")}
            variant="outline"
            confirm={t("Cancel this booking?")}
          />
        )}
        {phone && <p className="text-slate-500">{t("Questions? Call {phone}.", { phone })}</p>}
      </CardContent>
    </Card>
  );
}

const stillAhead = async (b: { status: string; startsAt: Date }) => ({
  open: (b.status === "waiting" || b.status === "booked") && b.startsAt.getTime() > Date.now(),
});
