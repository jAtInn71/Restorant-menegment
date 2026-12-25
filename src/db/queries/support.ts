import { and, asc, desc, eq, gt, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { supportMessages, supportSessions, supportTickets, tenants, users } from "@/db/schema";
import { logAudit } from "@/db/queries/audit";
import { queueEmail } from "@/db/queries/emails";
import { logPlatform } from "@/db/queries/platform";
import { AppError } from "@/lib/errors";
import { siteUrl } from "@/lib/mail";

export const SUPPORT_MINUTES = 30;

// ============ Looking into a restaurant ============

export async function getSupportSession(userId: string, tenantId: string): Promise<typeof supportSessions.$inferSelect | null> {
  const [row] = await db
    .select()
    .from(supportSessions)
    .where(and(eq(supportSessions.userId, userId), eq(supportSessions.tenantId, tenantId), gt(supportSessions.expiresAt, sql`now()`)))
    .limit(1);
  return row ?? null;
}

/** Read-only, for half an hour. Both we and the restaurant can see afterwards that it happened. */
export async function startSupportSession(userId: string, tenantId: string, reason: string) {
  return db.transaction(async (tx) => {
    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, tenantId));
    if (!tenant) throw new AppError("This restaurant was not found");
    if (tenant.suspendedAt || tenant.closedAt) throw new AppError("This restaurant is switched off, so its screens cannot be opened");
    await tx.insert(supportSessions).values({ userId, tenantId, reason, expiresAt: sql`now() + make_interval(mins => ${SUPPORT_MINUTES})` });
    await logAudit(tx, { tenantId, userId }, "support.view", `Our support looked at your account (read-only): ${reason}`);
    await logPlatform(tx, { userId, tenantId, action: "support.view", summary: `Opened ${tenant.name} in support view: ${reason}` });
    return tenant;
  });
}

export const endSupportSessions = (userId: string) =>
  db.update(supportSessions).set({ expiresAt: sql`now()` }).where(and(eq(supportSessions.userId, userId), gt(supportSessions.expiresAt, sql`now()`)));

// ============ Tickets ============

export async function openTicket(
  tenantId: string,
  userId: string,
  data: { subject: string; priority: "low" | "normal" | "urgent"; body: string },
) {
  return db.transaction(async (tx) => {
    const { body, ...rest } = data;
    const [ticket] = await tx.insert(supportTickets).values({ ...rest, tenantId, openedBy: userId }).returning();
    await tx.insert(supportMessages).values({ ticketId: ticket.id, authorId: userId, fromPlatform: false, body });
    return ticket;
  });
}

/** `tenantId` is set when the restaurant answers, and limits it to its own tickets. */
export async function replyToTicket(ticketId: string, author: { userId: string; tenantId?: string }, body: string) {
  await db.transaction(async (tx) => {
    const [ticket] = await tx
      .select()
      .from(supportTickets)
      .where(and(eq(supportTickets.id, ticketId), author.tenantId ? eq(supportTickets.tenantId, author.tenantId) : undefined))
      .for("update");
    if (!ticket) throw new AppError("This question was not found");
    const fromPlatform = !author.tenantId;
    await tx.insert(supportMessages).values({ ticketId, authorId: author.userId, fromPlatform, body });
    await tx
      .update(supportTickets)
      .set({ status: fromPlatform ? "waiting_them" : "waiting_us", updatedAt: new Date() })
      .where(eq(supportTickets.id, ticketId));
    if (!fromPlatform || !ticket.openedBy) return;
    const [[asker], [tenant]] = [
      await tx.select().from(users).where(eq(users.id, ticket.openedBy)),
      await tx.select().from(tenants).where(eq(tenants.id, ticket.tenantId)),
    ];
    if (!asker.email) return;
    await queueEmail(tx, {
      to: asker.email,
      subject: `Answer to your question #${ticket.number}: ${ticket.subject}`,
      body: `${body}\n\nReply here: ${siteUrl(`/${tenant.slug}/owner/support/${ticket.id}`)}`,
    });
  });
}

export async function closeTicket(ticketId: string, tenantId?: string) {
  await db
    .update(supportTickets)
    .set({ status: "closed", updatedAt: new Date() })
    .where(and(eq(supportTickets.id, ticketId), tenantId ? eq(supportTickets.tenantId, tenantId) : undefined));
}

export const getTickets = (opts: { tenantId?: string; onlyOpen?: boolean }) =>
  db
    .select({ ticket: supportTickets, tenantName: tenants.name })
    .from(supportTickets)
    .innerJoin(tenants, eq(tenants.id, supportTickets.tenantId))
    .where(
      and(
        opts.tenantId ? eq(supportTickets.tenantId, opts.tenantId) : undefined,
        opts.onlyOpen ? ne(supportTickets.status, "closed") : undefined,
      ),
    )
    // Our turn first, urgent before the rest, then whoever has waited longest.
    .orderBy(
      sql`array_position(array['waiting_us','waiting_them','closed'], ${supportTickets.status})`,
      sql`array_position(array['urgent','normal','low'], ${supportTickets.priority})`,
      asc(supportTickets.updatedAt),
    )
    .limit(200);

export async function getTicket(ticketId: string, tenantId?: string) {
  const [row] = await db
    .select({ ticket: supportTickets, tenant: { id: tenants.id, name: tenants.name } })
    .from(supportTickets)
    .innerJoin(tenants, eq(tenants.id, supportTickets.tenantId))
    .where(and(eq(supportTickets.id, ticketId), tenantId ? eq(supportTickets.tenantId, tenantId) : undefined));
  if (!row) return null;
  const messages = await db
    .select({ message: supportMessages, authorName: users.name })
    .from(supportMessages)
    .leftJoin(users, eq(users.id, supportMessages.authorId))
    .where(eq(supportMessages.ticketId, ticketId))
    .orderBy(asc(supportMessages.createdAt), desc(supportMessages.id));
  return { ...row, messages };
}
