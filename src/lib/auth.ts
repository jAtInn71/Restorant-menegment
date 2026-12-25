import { cache } from "react";
import NextAuth, { CredentialsSignin, type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import bcrypt from "bcryptjs";
import { db } from "@/db";
import { users, accounts, sessions, verificationTokens } from "@/db/schema";
import { clearLimit, withinLimit } from "@/db/queries/rate-limit";
import { checkTwoStep, findUserByEmail, getUser, loginWithCode } from "@/db/queries/users";
import { loginSchema, phoneLoginSchema } from "@/lib/validation";
import { authConfig, type LoginFacts } from "@/lib/auth.config";
import { clientIp } from "@/lib/client-ip";

declare module "next-auth" {
  interface Session {
    user: { id: string } & LoginFacts & DefaultSession["user"];
  }
}

// next-auth/jwt only re-exports this module, so the augmentation goes on the original.
declare module "@auth/core/jwt" {
  interface JWT {
    /** Must equal the account's own number, otherwise the login has been ended. */
    version?: number;
    facts?: LoginFacts;
  }
}

class LoginError extends CredentialsSignin {
  constructor(public code: "too_many" | "disabled" | "code_needed" | "code_wrong") {
    super();
  }
}

// Compared when the email is unknown, so the answer takes equally long.
const NO_PASSWORD = "$2b$12$C6UzMDM.H6dfI/f/IKcEeO7ZFSg0iPT6cGVoYQXy7CLfm5kpCY9Iu";

/** Once per page load, however many parts of the page ask who is logged in. */
const currentUser = cache(getUser);

export const { handlers, signIn, signOut, auth } = NextAuth({
  ...authConfig,
  adapter: DrizzleAdapter(db, {
    usersTable: users,
    accountsTable: accounts,
    sessionsTable: sessions,
    verificationTokensTable: verificationTokens,
  }),
  callbacks: {
    ...authConfig.callbacks,
    /** Runs whenever a page asks who is logged in, so disabling someone or changing their role counts at once. */
    async jwt({ token, user: justLoggedIn }) {
      const user = token.sub ? await currentUser(token.sub) : null;
      if (!user || user.disabledAt) return null;
      // Logins from before versions existed count as the first one.
      const version = justLoggedIn ? user.sessionVersion : (token.version ?? 1);
      if (version !== user.sessionVersion) return null;
      const facts = { platformRole: user.platformRole, twoStep: !!user.totpEnabledAt, verified: !!user.emailVerified };
      return { ...token, name: user.name, email: user.email, version, facts };
    },
  },
  providers: [
    Credentials({
      credentials: { email: {}, password: {}, code: {} },
      authorize: async (raw, request) => {
        const parsed = loginSchema.safeParse(raw);
        if (!parsed.success) return null;
        const { email, password, code } = parsed.data;

        const ip = clientIp(request.headers);
        const pair = `login:${email}:${ip}`;
        // Per account and address, so a stranger cannot lock the real owner out;
        // plus wider limits for guessing spread over many accounts or addresses.
        const allowed = [
          await withinLimit(pair, 10, 15),
          await withinLimit(`login-ip:${ip}`, 100, 15),
          await withinLimit(`login-email:${email}`, 100, 60),
        ];
        if (allowed.includes(false)) throw new LoginError("too_many");

        const user = await findUserByEmail(email);
        const valid = await bcrypt.compare(password, user?.passwordHash ?? NO_PASSWORD);
        if (!user?.passwordHash || !valid) return null;
        if (user.disabledAt) throw new LoginError("disabled");
        if (user.totpEnabledAt) {
          if (!code) throw new LoginError("code_needed");
          if (!(await withinLimit(`code:${user.id}`, 10, 15))) throw new LoginError("too_many");
          if (!(await checkTwoStep(user.id, code))) throw new LoginError("code_wrong");
          await clearLimit(`code:${user.id}`);
        }
        await clearLimit(pair);
        return { id: user.id, email: user.email, name: user.name };
      },
    }),
    Credentials({
      id: "phone",
      credentials: { phone: {}, code: {} },
      authorize: async (raw, request) => {
        const parsed = phoneLoginSchema.safeParse(raw);
        if (!parsed.success) return null;
        const { phone, code } = parsed.data;
        // Next to the few tries each code allows, so that nobody guesses along many numbers.
        if (!(await withinLimit(`phone-login:${clientIp(request.headers)}`, 60, 15))) throw new LoginError("too_many");
        const user = await loginWithCode(phone, code);
        if (!user) return null;
        if (user.disabledAt) throw new LoginError("disabled");
        return { id: user.id, name: user.name };
      },
    }),
  ],
});
