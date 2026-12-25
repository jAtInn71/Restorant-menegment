import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { cashShifts, payments, users } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import type { Actor, Tx } from "@/db/tx";
import { AppError } from "@/lib/errors";
import { fromPaise, toPaise } from "@/lib/money";

/**
 * "share" lets several payments through at once but makes closing wait for
 * them, so no payment can slip in after the cash was counted.
 */
export async function lockOpenShift(tx: Tx, outletId: string, mode: "share" | "update") {
  const [shift] = await tx
    .select()
    .from(cashShifts)
    .where(and(eq(cashShifts.outletId, outletId), isNull(cashShifts.closedAt)))
    .for(mode);
  if (!shift) throw new AppError("No shift is open. Open a shift first");
  return shift;
}

export async function openShift(actor: Actor, openingCash: number) {
  return db.transaction(async (tx) => {
    const [shift] = await tx
      .insert(cashShifts)
      .values({
        tenantId: actor.tenantId,
        outletId: actor.outletId,
        openedBy: actor.userId,
        openingCash: openingCash.toFixed(2),
      })
      .onConflictDoNothing()
      .returning();
    if (!shift) throw new AppError("A shift is already open at this outlet");
    await logAudit(tx, actor, "shift.open", `Opened a shift with ₹${shift.openingCash} in the drawer`);
    return shift;
  });
}

type MethodTotals = Record<"cash" | "upi" | "card" | "other", number>;

/** Net paise per payment method: received, less reversals and refunds. */
export async function getShiftTotals(tx: Pick<Tx, "select">, shiftId: string): Promise<MethodTotals> {
  const rows = await tx
    .select({
      method: payments.method,
      net: sql<string>`SUM(CASE WHEN ${payments.kind} = 'payment' THEN ${payments.amount} ELSE -${payments.amount} END)`,
    })
    .from(payments)
    .where(eq(payments.shiftId, shiftId))
    .groupBy(payments.method);
  const totals: MethodTotals = { cash: 0, upi: 0, card: 0, other: 0 };
  for (const row of rows) if (row.method !== "online") totals[row.method] = toPaise(row.net);
  return totals;
}

export async function closeShift(actor: Actor, countedCash: number, note?: string) {
  return db.transaction(async (tx) => {
    const shift = await lockOpenShift(tx, actor.outletId, "update");
    const expected = toPaise(shift.openingCash) + (await getShiftTotals(tx, shift.id)).cash;
    const difference = toPaise(countedCash) - expected;
    if (difference !== 0 && !note) {
      const size = `₹${fromPaise(Math.abs(difference))}`;
      throw new AppError(`The cash is ${size} ${difference > 0 ? "more" : "less"} than expected. Count again, or add a note`);
    }
    const [closed] = await tx
      .update(cashShifts)
      .set({
        closedAt: new Date(),
        closedBy: actor.userId,
        expectedCash: fromPaise(expected),
        countedCash: countedCash.toFixed(2),
        note: note || null,
      })
      .where(eq(cashShifts.id, shift.id))
      .returning();
    await logAudit(
      tx,
      actor,
      "shift.close",
      `Closed the shift. Expected ₹${closed.expectedCash}, counted ₹${closed.countedCash}, difference ₹${fromPaise(difference)}`,
    );
    return closed;
  });
}

export async function getOpenShift(outletId: string) {
  const [row] = await db
    .select({ shift: cashShifts, openedByName: users.name })
    .from(cashShifts)
    .leftJoin(users, eq(users.id, cashShifts.openedBy))
    .where(and(eq(cashShifts.outletId, outletId), isNull(cashShifts.closedAt)));
  return row ?? null;
}

/** Closed shifts, newest first. Cashiers pass their own id and see only shifts they opened. */
export async function getClosedShifts(outletId: string, opts: { openedBy?: string; limit?: number } = {}) {
  return db
    .select({ shift: cashShifts, openedByName: users.name })
    .from(cashShifts)
    .leftJoin(users, eq(users.id, cashShifts.openedBy))
    .where(
      and(
        eq(cashShifts.outletId, outletId),
        sql`${cashShifts.closedAt} IS NOT NULL`,
        opts.openedBy ? eq(cashShifts.openedBy, opts.openedBy) : undefined,
      ),
    )
    .orderBy(desc(cashShifts.closedAt))
    .limit(opts.limit ?? 20);
}
