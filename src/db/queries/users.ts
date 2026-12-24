import { count, eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";

export async function findUserByEmail(email: string) {
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  return user ?? null;
}

export async function countAllUsers() {
  const [row] = await db.select({ total: count() }).from(users);
  return row?.total ?? 0;
}

export type NewUser = {
  email: string;
  passwordHash: string;
  displayName?: string;
};

export async function createUser(data: NewUser) {
  const [created] = await db.insert(users).values(data).returning();
  return created;
}
