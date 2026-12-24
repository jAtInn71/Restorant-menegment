import { eq, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { rateLimits } from "@/db/schema";
import { AppError } from "@/lib/errors";

/** Counts one try. False once there were more than `limit` within the window. */
export async function withinLimit(key: string, limit: number, minutes: number) {
  const resetAt = sql`now() + make_interval(mins => ${minutes})`;
  const [row] = await db
    .insert(rateLimits)
    .values({ key, hits: 1, resetAt })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        hits: sql`CASE WHEN ${rateLimits.resetAt} <= now() THEN 1 ELSE ${rateLimits.hits} + 1 END`,
        resetAt: sql`CASE WHEN ${rateLimits.resetAt} <= now() THEN ${resetAt} ELSE ${rateLimits.resetAt} END`,
      },
    })
    .returning({ hits: rateLimits.hits });
  return row.hits <= limit;
}

export async function requireLimit(key: string, limit: number, minutes: number) {
  if (!(await withinLimit(key, limit, minutes))) throw new AppError("Too many tries. Please wait a few minutes and try again");
}

export const clearLimit = (key: string) => db.delete(rateLimits).where(eq(rateLimits.key, key));
export const deleteOldLimits = () => db.delete(rateLimits).where(lt(rateLimits.resetAt, sql`now()`));
