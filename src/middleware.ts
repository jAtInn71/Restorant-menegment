import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/lib/auth.config";

// Uses the Edge-safe authConfig (not the full "@/lib/auth"), since middleware
// runs on the Edge runtime where the Drizzle Postgres adapter and bcrypt
// (Node-only) can't load — this only decodes the JWT, it never touches the DB.
const { auth } = NextAuth(authConfig);

// Coarse gating only: is there a session, and is the platform admin area
// restricted to platform admins. Fine-grained per-tenant role checks (owner
// vs manager vs customer) require a DB membership lookup and happen in
// requireTenantRole() at the layout/page level instead.
export default auth((req) => {
  const { pathname } = req.nextUrl;
  const isLoggedIn = !!req.auth;

  if (pathname.startsWith("/admin")) {
    if (!isLoggedIn || req.auth?.user.platformRole !== "admin") {
      const loginUrl = new URL("/login", req.nextUrl);
      loginUrl.searchParams.set("callbackUrl", pathname);
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next();
  }

  const ownerOrManagerMatch = pathname.match(/^\/([^/]+)\/(owner|manager)(\/|$)/);
  if (ownerOrManagerMatch && !isLoggedIn) {
    const loginUrl = new URL("/login", req.nextUrl);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
});

export const config = {
  matcher: ["/admin/:path*", "/:tenantSlug/owner/:path*", "/:tenantSlug/manager/:path*"],
};
