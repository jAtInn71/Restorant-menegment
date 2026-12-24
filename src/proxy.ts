import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/lib/auth.config";

const { auth } = NextAuth(authConfig);

// Only sends visitors without a login to the login page. What a person may see
// or do is always decided by requirePermission(), requirePlatform() and the
// like, next to the data itself.
export default auth((req) => {
  if (req.auth) return NextResponse.next();
  const loginUrl = new URL("/login", req.nextUrl);
  loginUrl.searchParams.set("callbackUrl", req.nextUrl.pathname);
  return NextResponse.redirect(loginUrl);
});

export const config = {
  matcher: [
    "/admin/:path*",
    "/account/:path*",
    "/restaurants",
    "/:tenantSlug/owner/:path*",
    "/:tenantSlug/manager/:path*",
    "/:tenantSlug/staff/:path*",
  ],
};
