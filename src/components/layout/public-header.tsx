import { ShoppingBagIcon } from "@heroicons/react/24/outline";
import Link from "next/link";
import { LogoutButton } from "@/components/layout/logout-button";
import { ActionForm } from "@/components/ui/action-form";
import { setLanguageAction } from "@/app/[tenantSlug]/(customer)/actions";
import { LANGUAGES, type Language } from "@/lib/i18n";
import { getText } from "@/lib/language";
import { CartCountBadge } from "@/components/cart/cart-count-badge";

export async function PublicHeader({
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
  const { t, language } = await getText();
  return (
    <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
        <Link href={`/${tenantSlug}/menu`} className="font-display text-lg font-semibold tracking-tight text-slate-900">
          {tenantName}
        </Link>
        <nav className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-medium whitespace-nowrap text-slate-600">
          {(Object.keys(LANGUAGES) as Language[])
            .filter((l) => l !== language)
            .map((l) => (
              // Always written in its own language, so that whoever needs it can read it.
              <div key={l} lang={l}>
                <ActionForm action={setLanguageAction.bind(null, tenantSlug, l)} submit={LANGUAGES[l]} variant="ghost" size="sm" />
              </div>
            ))}
          {takesBookings && (
            <Link href={`/${tenantSlug}/book`} className="hover:text-slate-900">
              {t("Book a table")}
            </Link>
          )}
          {isLoggedIn && (
            <Link href={`/${tenantSlug}/orders`} className="hover:text-slate-900">
              {t("My Orders")}
            </Link>
          )}
          <Link href={`/${tenantSlug}/cart`} className="relative flex items-center gap-1.5 rounded-full bg-accent/10 px-3 py-1.5 text-slate-900 hover:bg-accent/20">
            <ShoppingBagIcon aria-hidden="true" className="h-5 w-5" />
            {t("Cart")}
            <CartCountBadge />
          </Link>
          {isLoggedIn ? (
            <LogoutButton label={t("Log out")} />
          ) : (
            canLogIn && (
              <Link href={`/login/phone?callbackUrl=/${tenantSlug}/orders`} className="hover:text-slate-900">
                {t("Log in")}
              </Link>
            )
          )}
        </nav>
      </div>
    </header>
  );
}
