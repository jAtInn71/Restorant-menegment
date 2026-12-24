import type { NextAuthConfig } from "next-auth";
import type { PlatformRole } from "@/lib/platform";

export type LoginFacts = { platformRole: PlatformRole | null; twoStep: boolean; verified: boolean };

/**
 * The part of the login setup shared with proxy.ts, which only checks that a
 * login cookie is genuine. It must never import the database: whether the
 * account still exists and what it may do is looked up in auth.ts, every time.
 */
export const authConfig = {
  pages: { signIn: "/login" },
  session: { strategy: "jwt" },
  providers: [],
  callbacks: {
    session({ session, token }) {
      session.user.id = token.sub!;
      session.user.platformRole = token.facts?.platformRole ?? null;
      session.user.twoStep = token.facts?.twoStep ?? false;
      session.user.verified = token.facts?.verified ?? false;
      return session;
    },
  },
} satisfies NextAuthConfig;
