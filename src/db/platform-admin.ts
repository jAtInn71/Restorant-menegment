import { config } from "dotenv";
config({ path: ".env.local" });

import { eq } from "drizzle-orm";

// Makes someone who already signed up a super admin of the platform:
//   npm run platform:admin -- name@example.com
// Only for the first one. Everyone after that gets a role under Admin, People.
async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) throw new Error("Write the email behind the command");
  const { db } = await import("./index");
  const { platformAudit, users } = await import("./schema");
  await db.transaction(async (tx) => {
    const [user] = await tx.update(users).set({ platformRole: "admin" }).where(eq(users.email, email)).returning();
    if (!user) throw new Error("Nobody has signed up with this email yet");
    await tx.insert(platformAudit).values({ action: "user.role", summary: `${email} is now Super admin (from the command line)` });
  });
  console.log("Done. On the next visit to /admin they are asked to switch on two-step login.");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
