import Link from "next/link";
import { LogoutButton } from "@/components/layout/logout-button";
import { CartCountBadge } from "@/components/cart/cart-count-badge";

export function PublicHeader({
  tenantName,
  tenantSlug,
  isLoggedIn,
  takesBookings,
  canLogIn,
}: {
  tenantName: string;
  tenantSlug: string;
  isLoggedIn: boolean;
  takesBookings: boolean;
  canLogIn: boolean;
}) {
  return (
    <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
        <Link href={`/${tenantSlug}/menu`} className="text-base font-semibold text-slate-900">
          {tenantName}
        </Link>
        <nav className="flex items-center gap-4 text-sm font-medium whitespace-nowrap text-slate-600">
          {takesBookings && (
            <Link href={`/${tenantSlug}/book`} className="hover:text-slate-900">
              Book a table
            </Link>
          )}
          {isLoggedIn && (
            <Link href={`/${tenantSlug}/orders`} className="hover:text-slate-900">
              My Orders
            </Link>
          )}
          <Link href={`/${tenantSlug}/cart`} className="relative hover:text-slate-900">
            Cart
            <CartCountBadge />
          </Link>
          {isLoggedIn ? (
            <LogoutButton />
          ) : (
            canLogIn && (
              <Link href={`/login/phone?callbackUrl=/${tenantSlug}/orders`} className="hover:text-slate-900">
                Log in
              </Link>
            )
          )}
        </nav>
      </div>
    </header>
  );
}
