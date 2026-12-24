import type { NextAuthConfig } from "next-auth";

/**
 * Edge-safe subset of the NextAuth config, shared between middleware (which runs
 * on the Edge runtime) and the full config in auth.ts. Must never import anything
 * that pulls in `pg` or `bcryptjs` (Node-only) — the Drizzle adapter and the
 * Credentials provider's authorize() belong in auth.ts, not here.
 */
export const authConfig = {
  pages: { signIn: "/login" },
  session: { strategy: "jwt" },
  providers: [],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.platformRole = (user as { platformRole: "admin" | null }).platformRole;
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = token.sub!;
      session.user.platformRole = token.platformRole ?? null;
      return session;
    },
  },
} satisfies NextAuthConfig;
