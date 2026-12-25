import { and, asc, eq, gt, gte, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { orders, outlets, reservations, tables } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { notifyBooking } from "@/db/queries/messages";
import { businessDate, lockRequest, type Actor, type Tx } from "@/db/tx";
import { addDays, clockTime, localTime } from "@/lib/day";
import { AppError } from "@/lib/errors";
import { formatDateTime } from "@/lib/format";
import { OPEN_STATUSES } from "@/lib/order-status";
import { isUuid } from "@/lib/utils";

export type Booking = typeof reservations.$inferSelect;
type Outlet = typeof outlets.$inferSelect;
type Place = { id: string; timezone: string };

/** How far ahead guests can book, and how short before. */
export const BOOKING_DAYS_AHEAD = 60;
const SLOT_MINUTES = 30;
const NOTICE_MINUTES = 30;
const MINUTE = 60_000;

/** All bookings of an outlet are changed one after another, so no table is given away twice. */
const lockBookings = (tx: Tx, outletId: string) => lockRequest(tx, outletId, "bookings");
const label = (b: Pick<Booking, "guestName" | "partySize">) => `${b.guestName}, ${b.partySize} people`;

/** The times a guest can choose from, as "19:30". */
export function bookingTimes({ bookingFrom, bookingTo }: Pick<Outlet, "bookingFrom" | "bookingTo">) {
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const times: string[] = [];
  for (let at = minutes(bookingFrom); at <= minutes(bookingTo); at += SLOT_MINUTES) {
    times.push(`${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`);
  }
  return times;
}

/** Everything that decides which tables are free, for one stretch of time. */
async function loadTables(tx: Pick<Tx, "select">, outletId: string, from: Date, to: Date) {
  const all = await tx.select().from(tables).where(eq(tables.outletId, outletId)).orderBy(asc(tables.capacity), asc(tables.name));
  const taken = await tx
    .select()
    .from(reservations)
    .where(
      and(
        eq(reservations.outletId, outletId),
        inArray(reservations.status, ["booked", "seated"]),
        lt(reservations.startsAt, to),
        gt(reservations.endsAt, from),
      ),
    );
  const busy = await tx
    .select({ tableId: orders.tableId })
    .from(orders)
    .where(and(eq(orders.outletId, outletId), inArray(orders.status, OPEN_STATUSES)));
  return { all, taken, busyNow: new Set(busy.map((b) => b.tableId)) };
}

function freeTables({ all, taken, busyNow }: Awaited<ReturnType<typeof loadTables>>, start: Date, end: Date, exceptId?: string) {
  // Guests who sit there now may still be there in an hour.
  const soon = start.getTime() - Date.now() < 60 * MINUTE;
  return all.filter(
    (table) =>
      !taken.some((b) => b.tableId === table.id && b.id !== exceptId && b.startsAt < end && b.endsAt > start) &&
      !(soon && (busyNow.has(table.id) || table.status !== "available")),
  );
}

/** Each time of a day, and whether a table for this many people is free. Times that are over are left out. */
export async function getBookingSlots(outlet: Outlet, timezone: string, day: string, partySize: number) {
  const times = bookingTimes(outlet).map((time) => ({ time, start: localTime(day, time, timezone) }));
  if (times.length === 0) return [];
  const length = outlet.bookingMinutes * MINUTE;
  const state = await loadTables(db, outlet.id, times[0].start, new Date(times.at(-1)!.start.getTime() + length));
  return times
    .filter(({ start }) => start.getTime() >= Date.now() + NOTICE_MINUTES * MINUTE)
    .map(({ time, start }) => ({
      time,
      free: freeTables(state, start, new Date(start.getTime() + length)).some((t) => t.capacity >= partySize),
    }));
}

export type NewBooking = {
  outletId: string;
  guestName: string;
  guestPhone: string;
  partySize: number;
  day: string;
  time: string;
  note?: string | null;
  requestKey?: string;
};

/** Books the smallest table that fits, or puts the guest on the waiting list. `actor` is set when staff takes the booking. */
export async function createBooking(
  tenant: Place,
  input: NewBooking,
  by: { actor: Actor } | { customerId: string | null },
): Promise<Booking> {
  const actor = "actor" in by ? by.actor : null;
  return db.transaction(async (tx) => {
    await lockBookings(tx, input.outletId);
    if (input.requestKey) {
      const [same] = await tx
        .select()
        .from(reservations)
        .where(and(eq(reservations.tenantId, tenant.id), eq(reservations.requestKey, input.requestKey)));
      if (same) return same;
    }
    const [outlet] = await tx
      .select()
      .from(outlets)
      .where(and(eq(outlets.id, input.outletId), eq(outlets.tenantId, tenant.id), eq(outlets.isActive, true)));
    if (!outlet) throw new AppError("This outlet was not found");

    const startsAt = localTime(input.day, input.time, tenant.timezone);
    const endsAt = new Date(startsAt.getTime() + outlet.bookingMinutes * MINUTE);
    if (input.day > addDays(businessDate(tenant.timezone), BOOKING_DAYS_AHEAD)) {
      throw new AppError(`Bookings are possible up to ${BOOKING_DAYS_AHEAD} days ahead`);
    }
    if (actor) {
      if (startsAt.getTime() < Date.now() - 30 * MINUTE) throw new AppError("This time is already over");
    } else {
      if (!outlet.takesBookings) throw new AppError(`${outlet.name} does not take bookings online`);
      if (!bookingTimes(outlet).includes(input.time)) throw new AppError("Choose one of the times shown");
      if (startsAt.getTime() < Date.now() + NOTICE_MINUTES * MINUTE) throw new AppError("This time is too soon. Please call us or choose a later one");
    }
    const [twice] = await tx
      .select({ id: reservations.id })
      .from(reservations)
      .where(
        and(
          eq(reservations.outletId, outlet.id),
          eq(reservations.guestPhone, input.guestPhone),
          inArray(reservations.status, ["waiting", "booked"]),
          lt(reservations.startsAt, endsAt),
          gt(reservations.endsAt, startsAt),
        ),
      )
      .limit(1);
    if (twice) throw new AppError("There is already a booking with this phone number around that time");

    const free = freeTables(await loadTables(tx, outlet.id, startsAt, endsAt), startsAt, endsAt);
    const table = free.find((t) => t.capacity >= input.partySize);
    const [booking] = await tx
      .insert(reservations)
      .values({
        tenantId: tenant.id,
        outletId: outlet.id,
        tableId: table?.id,
        customerId: "customerId" in by ? by.customerId : null,
        source: actor ? "staff" : "online",
        guestName: input.guestName,
        guestPhone: input.guestPhone,
        partySize: input.partySize,
        startsAt,
        endsAt,
        status: table ? "booked" : "waiting",
        note: input.note,
        requestKey: input.requestKey,
      })
      .returning();
    const when = formatDateTime(startsAt, tenant.timezone);
    await logAudit(
      tx,
      actor ?? { tenantId: tenant.id, outletId: outlet.id, userId: null },
      "booking.create",
      `${label(booking)}, ${when}: ${table ? `table ${table.name}` : "waiting list"}`,
    );
    await notifyBooking(tx, booking, table ? "booking_confirmed" : "booking_waiting");
    return booking;
  });
}

/** Gives tables that just became free to the waiting list, first come first served. */
async function serveWaitingList(tx: Tx, outletId: string) {
  const waiting = await tx
    .select()
    .from(reservations)
    .where(
      and(
        eq(reservations.outletId, outletId),
        eq(reservations.status, "waiting"),
        // Nobody can be expected to come at once.
        gt(reservations.startsAt, new Date(Date.now() + NOTICE_MINUTES * MINUTE)),
      ),
    )
    .orderBy(asc(reservations.createdAt));
  for (const guest of waiting) {
    const free = freeTables(await loadTables(tx, outletId, guest.startsAt, guest.endsAt), guest.startsAt, guest.endsAt);
    const table = free.find((t) => t.capacity >= guest.partySize);
    if (!table) continue;
    const [booked] = await tx
      .update(reservations)
      .set({ status: "booked", tableId: table.id, updatedAt: new Date() })
      .where(eq(reservations.id, guest.id))
      .returning();
    await logAudit(tx, { tenantId: guest.tenantId, outletId, userId: null }, "booking.table", `${label(guest)} moved up from the waiting list to table ${table.name}`);
    await notifyBooking(tx, booked, "booking_confirmed");
  }
}

async function lockBooking(tx: Tx, scope: { tenantId: string; outletId: string }, bookingId: string) {
  await lockBookings(tx, scope.outletId);
  const [booking] = isUuid(bookingId)
    ? await tx
        .select()
        .from(reservations)
        .where(and(eq(reservations.id, bookingId), eq(reservations.tenantId, scope.tenantId), eq(reservations.outletId, scope.outletId)))
        .for("update")
    : [];
  if (!booking) throw new AppError("This booking was not found");
  return booking;
}

/** Staff may choose a table that is too small, for example when they push two together. Never one that is taken. */
export async function giveTable(actor: Actor, bookingId: string, tableId: string) {
  await db.transaction(async (tx) => {
    const booking = await lockBooking(tx, actor, bookingId);
    if (booking.status !== "waiting" && booking.status !== "booked") throw new AppError("This booking is already closed");
    if (booking.tableId === tableId && booking.status === "booked") return;
    const { all, taken } = await loadTables(tx, actor.outletId, booking.startsAt, booking.endsAt);
    const table = all.find((t) => t.id === tableId);
    if (!table) throw new AppError("This table was not found");
    const other = taken.find((b) => b.tableId === tableId && b.id !== booking.id);
    if (other) throw new AppError(`Table ${table.name} is booked for ${other.guestName} at that time`);
    const [booked] = await tx
      .update(reservations)
      .set({ tableId, status: "booked", updatedAt: new Date() })
      .where(eq(reservations.id, booking.id))
      .returning();
    await logAudit(tx, actor, "booking.table", `${label(booking)}: table ${table.name}`);
    if (booking.status === "waiting") await notifyBooking(tx, booked, "booking_confirmed");
    else await serveWaitingList(tx, actor.outletId);
  });
}

export const BOOKING_MOVES = {
  seated: { from: ["booked"], text: "arrived" },
  finished: { from: ["seated"], text: "left" },
  cancelled: { from: ["waiting", "booked"], text: "cancelled" },
  no_show: { from: ["booked"], text: "did not come" },
} as const satisfies Record<string, { from: readonly Booking["status"][]; text: string }>;
export type BookingMove = keyof typeof BOOKING_MOVES;

export async function moveBooking(actor: Actor, bookingId: string, to: BookingMove) {
  await db.transaction(async (tx) => {
    const booking = await lockBooking(tx, actor, bookingId);
    // A second tap, or a colleague was faster.
    if (booking.status === to) return;
    if (!(BOOKING_MOVES[to].from as readonly string[]).includes(booking.status)) throw new AppError("This booking was already changed. Please look again");
    if (to === "no_show" && booking.startsAt > new Date()) throw new AppError("Their time has not come yet");
    if (to === "seated" && booking.startsAt.getTime() - Date.now() > 3 * 60 * MINUTE) throw new AppError("This booking is for later");
    const [moved] = await tx
      .update(reservations)
      .set({ status: to, updatedAt: new Date() })
      .where(eq(reservations.id, booking.id))
      .returning();
    if (to === "seated" && booking.tableId) {
      await tx.update(tables).set({ status: "occupied", updatedAt: new Date() }).where(eq(tables.id, booking.tableId));
    }
    await logAudit(tx, actor, `booking.${to}`, `${label(booking)}: ${BOOKING_MOVES[to].text}`);
    if (to === "cancelled") await notifyBooking(tx, moved, "booking_cancelled");
    if (to !== "seated") await serveWaitingList(tx, actor.outletId);
  });
}

/** By the guest, who has the link from the message. */
export async function cancelOwnBooking(tenantId: string, bookingId: string) {
  const found = await getBooking(tenantId, bookingId);
  if (!found) throw new AppError("This booking was not found");
  const { outletId } = found.booking;
  await db.transaction(async (tx) => {
    const booking = await lockBooking(tx, { tenantId, outletId }, bookingId);
    if (booking.status === "cancelled") return;
    if ((booking.status !== "booked" && booking.status !== "waiting") || booking.startsAt < new Date()) {
      throw new AppError("This booking can no longer be cancelled here. Please call us");
    }
    await tx.update(reservations).set({ status: "cancelled", updatedAt: new Date() }).where(eq(reservations.id, bookingId));
    await logAudit(tx, { tenantId, outletId, userId: null }, "booking.cancelled", `${label(booking)}: cancelled by the guest`);
    await serveWaitingList(tx, outletId);
  });
}

export async function getBooking(tenantId: string, bookingId: string) {
  if (!isUuid(bookingId)) return null;
  const [row] = await db
    .select({ booking: reservations, outlet: outlets })
    .from(reservations)
    .innerJoin(outlets, eq(outlets.id, reservations.outletId))
    .where(and(eq(reservations.id, bookingId), eq(reservations.tenantId, tenantId)));
  return row ?? null;
}

export async function getBookingsOfDay(outletId: string, timezone: string, day: string) {
  return db
    .select({ booking: reservations, tableName: tables.name })
    .from(reservations)
    .leftJoin(tables, eq(tables.id, reservations.tableId))
    .where(
      and(
        eq(reservations.outletId, outletId),
        gte(reservations.startsAt, localTime(day, "00:00", timezone)),
        lt(reservations.startsAt, localTime(addDays(day, 1), "00:00", timezone)),
      ),
    )
    .orderBy(asc(reservations.startsAt), asc(reservations.createdAt));
}

/** For the floor screen: who is expected at which table in the next two hours. */
export async function getExpected(outletId: string, timezone: string) {
  const rows = await db
    .select()
    .from(reservations)
    .where(
      and(
        eq(reservations.outletId, outletId),
        eq(reservations.status, "booked"),
        lt(reservations.startsAt, sql`now() + interval '2 hours'`),
        gt(reservations.endsAt, sql`now()`),
      ),
    )
    .orderBy(asc(reservations.startsAt));
  return rows.map((b) => ({ id: b.id, tableId: b.tableId, guestName: b.guestName, partySize: b.partySize, time: clockTime(b.startsAt, timezone) }));
}

export async function saveBookingRules(
  actor: Actor,
  rules: Pick<Outlet, "takesBookings" | "bookingFrom" | "bookingTo" | "bookingMinutes">,
) {
  await db.transaction(async (tx) => {
    await tx
      .update(outlets)
      .set({ ...rules, updatedAt: new Date() })
      .where(and(eq(outlets.id, actor.outletId), eq(outlets.tenantId, actor.tenantId)));
    await logAudit(
      tx,
      actor,
      "booking.rules",
      `Online booking ${rules.takesBookings ? "on" : "off"}, ${rules.bookingFrom} to ${rules.bookingTo}, ${rules.bookingMinutes} minutes each`,
    );
  });
}
