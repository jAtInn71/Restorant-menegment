import type { Metadata } from "next";
import {
  BanknotesIcon,
  BuildingStorefrontIcon,
  ClipboardDocumentListIcon,
  CubeIcon,
  FireIcon,
  MoonIcon,
  QrCodeIcon,
  ReceiptPercentIcon,
  ShoppingBagIcon,
  SunIcon,
} from "@heroicons/react/24/outline";
import { ArrowRightIcon, CheckCircleIcon } from "@heroicons/react/20/solid";
import Image from "next/image";
import Link from "next/link";
import { requestDemoAction } from "@/app/actions";
import table from "@/assets/table.jpg";
import thali from "@/assets/thali.jpg";
import { ChefHat } from "@/components/layout/chef-hat";
import paneer from "@/db/demo-photos/paneer-tikka.jpg";
import { planFacts } from "@/components/plan-facts";
import { ActionForm } from "@/components/ui/action-form";
import { buttonVariants } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input, Textarea } from "@/components/ui/input";
import { getPlatformSettings } from "@/db/queries/platform";
import { getPlans } from "@/db/queries/subscriptions";
import { auth } from "@/lib/auth";
import { formatCurrency } from "@/lib/format";

export async function generateMetadata(): Promise<Metadata> {
  const { productName } = await getPlatformSettings();
  return {
    title: `${productName}: orders, kitchen, billing and stock for restaurants`,
    description: "Take orders at the table, send them to the kitchen, print GST bills and see what your food really costs.",
  };
}

// Only what the product does today. Add a line here when a phase is finished.
const DAY = [
  { time: "11:00", icon: SunIcon, title: "Open the day", text: "Count the cash drawer once and start the shift." },
  { time: "13:10", icon: ClipboardDocumentListIcon, title: "Take the order", text: "On a phone at the table: sizes, add-ons and notes. Guests can also order from your own web menu." },
  { time: "13:11", icon: FireIcon, title: "Kitchen sees it", text: "New dishes appear on the kitchen screen or print as a ticket. No shouting, no lost paper." },
  { time: "13:55", icon: BanknotesIcon, title: "Bill in one tap", text: "GST bill with CGST and SGST, discounts, split between cash, UPI and card." },
  { time: "23:30", icon: MoonIcon, title: "Close and compare", text: "The day report shows sales, tax and any cash that is missing." },
];
const FEATURES = [
  { icon: ShoppingBagIcon, title: "Online orders and delivery" },
  { icon: QrCodeIcon, title: "Table booking and QR menu" },
  { icon: CubeIcon, title: "Stock and purchases" },
  { icon: ReceiptPercentIcon, title: "GST bills and reports" },
  { icon: BuildingStorefrontIcon, title: "Many outlets, one login" },
];
const EVERYTHING = [
  "Tables and orders on any phone",
  "Kitchen screen and printed tickets",
  "Recipes with the real cost of each dish",
  "Staff attendance and salary",
  "Suppliers, orders and payments",
];
const MATERIALS = [
  "Stock goes down by itself with every dish you sell",
  "Purchase orders with your suppliers and their prices",
  "Cost and profit of every dish on the menu",
  "Waste with a reason, and a count that finds what is missing",
];

export default async function HomePage() {
  const [session, plans, settings] = [await auth(), await getPlans(true), await getPlatformSettings()];
  const loggedIn = !!session?.user;
  const start = loggedIn ? "/onboarding" : "/signup";
  const contact = [settings.supportPhone, settings.supportEmail].filter(Boolean).join(" · ");

  return (
    <div className="bg-[#fffdfa]">
      <div className="bg-cream">
        <header className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-8">
          <p className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <ChefHat className="h-8 w-8 text-[#a86a12]" />
            {settings.productName}
          </p>
          <nav aria-label="Main" className="flex items-center gap-2 text-sm font-semibold sm:gap-7">
            <a href="#features" className="hidden hover:underline md:block">
              Features
            </a>
            <a href="#day" className="hidden hover:underline md:block">
              How it works
            </a>
            <a href="#prices" className="hidden hover:underline md:block">
              Prices
            </a>
            <Link href={loggedIn ? "/restaurants" : "/login"} className="px-2 py-2 hover:underline">
              {loggedIn ? "My restaurants" : "Log in"}
            </Link>
            {!loggedIn && (
              <Link href={start} className={buttonVariants("primary", "md", "rounded-full px-5 font-semibold")}>
                Get started
              </Link>
            )}
          </nav>
        </header>
      </div>

      <main>
        <section className="relative isolate overflow-hidden rounded-b-[50%_2.5rem] bg-cream sm:rounded-b-[50%_4rem]">
          <div className="relative h-64 sm:h-80 lg:absolute lg:inset-y-0 lg:right-0 lg:-z-10 lg:h-auto lg:w-[62%]">
            <Image
              src={paneer}
              alt="Grilled paneer tikka with green chutney and onions"
              preload
              placeholder="blur"
              sizes="(min-width: 1024px) 62vw, 100vw"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-cream via-cream/10 to-transparent lg:bg-gradient-to-r lg:from-cream lg:via-cream/45 lg:to-transparent lg:[--tw-gradient-via-position:22%] lg:[--tw-gradient-to-position:48%]" />
          </div>
          <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-16 sm:px-8 lg:py-32">
            <h1 className="font-display max-w-xl text-5xl leading-[1.04] font-semibold tracking-tight sm:text-7xl">
              Run your restaurant <em className="text-[#a8570c]">smarter</em>
            </h1>
            <p className="mt-5 max-w-md text-lg text-slate-800">
              Orders, kitchen, GST bills and stock in one place. It runs in the browser of the phones and computers you already have.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href={start} className={buttonVariants("primary", "lg", "rounded-full px-7 font-semibold")}>
                Try it free for {settings.trialDays} days
                <ArrowRightIcon aria-hidden="true" className="h-4 w-4" />
              </Link>
              <a href="#demo" className={buttonVariants("outline", "lg", "rounded-full px-6 font-semibold")}>
                Ask for a demo
              </a>
            </div>
            <p className="mt-3 max-w-md text-sm text-slate-700">No card needed. You can stop at any time.</p>
          </div>
        </section>

        <section id="features" className="mx-auto w-full max-w-7xl px-4 pt-12 sm:px-8">
          <ul className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-5">
            {FEATURES.map((f) => (
              <li key={f.title} className="card-shadow flex flex-col items-center gap-3 rounded-[var(--radius-lg)] border border-[#f1e6d9] bg-white px-3 py-6 text-center text-sm font-semibold last:col-span-2 md:last:col-span-1">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#fbe9d2] text-[#7a4a10]">
                  <f.icon aria-hidden="true" className="h-6 w-6" />
                </span>
                {f.title}
              </li>
            ))}
          </ul>
        </section>

        <section className="mx-auto grid w-full max-w-7xl items-center gap-10 px-4 py-16 sm:px-8 lg:grid-cols-2 lg:gap-16">
          <Image
            src={thali}
            alt="A thali with curries, rice and papad"
            placeholder="blur"
            sizes="(min-width: 1024px) 45vw, 95vw"
            className="aspect-[3/2] w-full rounded-[1.75rem] object-cover"
          />
          <div>
            <h2 className="font-display text-4xl leading-tight font-semibold tracking-tight sm:text-5xl">
              Everything you need, in one place
            </h2>
            <ul className="mt-7 flex flex-col gap-3.5 text-lg">
              {EVERYTHING.map((line) => (
                <li key={line} className="flex items-center gap-3">
                  <CheckCircleIcon aria-hidden="true" className="h-6 w-6 shrink-0 text-leaf" />
                  {line}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="day" className="bg-pine text-white">
          <div className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-8">
            <h2 className="font-display text-4xl font-semibold tracking-tight">One working day</h2>
            <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {DAY.map((step) => (
                <li key={step.time} className="rounded-[var(--radius-lg)] border border-white/10 bg-white/5 p-5">
                  <step.icon aria-hidden="true" className="h-7 w-7 text-marigold" />
                  <p className="mt-4 text-sm font-medium text-marigold">{step.time}</p>
                  <h3 className="mt-1 font-semibold">{step.title}</h3>
                  <p className="mt-1 text-sm text-white/75">{step.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto grid w-full max-w-7xl items-center gap-10 px-4 py-16 sm:px-8 lg:grid-cols-2 lg:gap-16">
          <div className="relative pb-44 sm:pb-10 lg:order-last">
            <Image
              src={table}
              alt="A brass plate with small bowls of food"
              placeholder="blur"
              sizes="(min-width: 1024px) 45vw, 95vw"
              className="aspect-[4/3] w-full rounded-[1.75rem] object-cover"
            />
            <div className="absolute right-3 bottom-0 w-64 sm:-bottom-2">
              <SampleBill />
            </div>
          </div>
          <div>
            <h2 className="font-display text-4xl font-semibold tracking-tight text-balance">Where does the paneer go?</h2>
            <p className="mt-3 max-w-md text-slate-600">
              Tell us once what goes into a dish. After that you see how much material should be left, how much really is, and
              what the difference costs you.
            </p>
            <ul className="mt-6 flex flex-col gap-3">
              {MATERIALS.map((line) => (
                <li key={line} className="flex items-start gap-3">
                  <CheckCircleIcon aria-hidden="true" className="h-6 w-6 shrink-0 text-accent" />
                  {line}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="prices" className="bg-cream">
          <div className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-8">
            <h2 className="font-display text-4xl font-semibold tracking-tight">Prices</h2>
            <p className="mt-2 text-slate-600">
              Every plan has orders, kitchen, bills, payments, web menu and reports.{settings.gstin && " Prices are without GST."}
            </p>
            <div className="mt-8 grid gap-4 lg:grid-cols-3">
              {plans.map((plan) => (
                <article key={plan.id} className="card-shadow flex flex-col rounded-[var(--radius-lg)] bg-white p-6">
                  <h3 className="font-semibold">{plan.name}</h3>
                  <p className="mt-1 text-sm text-slate-600">{plan.description}</p>
                  <p className="mt-5 text-4xl font-bold tracking-tight">
                    {plan.monthlyPrice === null ? "Ask us" : formatCurrency(plan.monthlyPrice)}
                    {plan.monthlyPrice !== null && <span className="text-sm font-normal text-slate-500"> a month</span>}
                  </p>
                  <p className="min-h-5 text-sm text-slate-500">
                    {plan.yearlyPrice !== null && `or ${formatCurrency(plan.yearlyPrice)} a year`}
                  </p>
                  <ul className="mt-5 mb-6 flex flex-col gap-2 text-sm">
                    {planFacts(plan).map((fact) => (
                      <li key={fact} className="flex items-start gap-2">
                        <CheckCircleIcon aria-hidden="true" className="h-5 w-5 shrink-0 text-accent" />
                        {fact}
                      </li>
                    ))}
                  </ul>
                  {plan.monthlyPrice === null ? (
                    <a href="#demo" className={buttonVariants("outline", "md", "mt-auto rounded-full")}>
                      Talk to us
                    </a>
                  ) : (
                    <Link
                      href={loggedIn ? `/onboarding?plan=${plan.code}` : `/signup?callbackUrl=${encodeURIComponent(`/onboarding?plan=${plan.code}`)}`}
                      className={buttonVariants("primary", "md", "mt-auto rounded-full")}
                    >
                      Try {plan.name} free
                    </Link>
                  )}
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="demo" className="mx-auto grid w-full max-w-7xl gap-8 px-4 py-16 sm:px-8 lg:grid-cols-2">
          <div>
            <h2 className="font-display text-4xl font-semibold tracking-tight">See it with your own menu</h2>
            <p className="mt-3 max-w-md text-slate-600">Leave your number. We call you and show it on a few of your own dishes.</p>
            {contact && <p className="mt-3 text-slate-600">{contact}</p>}
          </div>
          <ActionForm action={requestDemoAction} submit="Ask for a demo" successMessage="Thank you. We will call you soon.">
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Your name" htmlFor="demo-name">
                <Input id="demo-name" name="name" required autoComplete="name" />
              </FormField>
              <FormField label="Restaurant" htmlFor="demo-restaurant">
                <Input id="demo-restaurant" name="restaurant" required />
              </FormField>
              <FormField label="Phone" htmlFor="demo-phone">
                <Input id="demo-phone" name="phone" required inputMode="tel" placeholder="9876543210" autoComplete="tel-national" />
              </FormField>
              <FormField label="City (optional)" htmlFor="demo-city">
                <Input id="demo-city" name="city" />
              </FormField>
            </div>
            <FormField label="Email (optional)" htmlFor="demo-email">
              <Input id="demo-email" name="email" type="email" autoComplete="email" />
            </FormField>
            <FormField label="What do you want to solve? (optional)" htmlFor="demo-message">
              <Textarea id="demo-message" name="message" rows={3} />
            </FormField>
            <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
          </ActionForm>
        </section>
      </main>

      <footer className="border-t border-slate-200">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap justify-between gap-2 px-4 py-6 sm:px-8 text-sm text-slate-500">
          <p>
            {settings.legalName ?? settings.productName}
            {settings.address && `, ${settings.address}`}
          </p>
          <p>{contact}</p>
        </div>
      </footer>
    </div>
  );
}

/** Looks like the bill the product prints, with made-up dishes. */
function SampleBill() {
  const rows = [
    ["Paneer Tikka, Full × 1", "₹320"],
    ["Butter Naan × 4", "₹200"],
    ["Fresh Lime Soda × 2", "₹160"],
  ];
  return (
    <figure className="w-full -rotate-2 bg-white p-4 font-mono text-[11px] text-slate-900 shadow-2xl">
      <p className="text-center text-sm font-semibold">Table 4 · Tax invoice</p>
      <p className="text-center text-slate-500">Example</p>
      <dl className="mt-3 flex flex-col gap-1 border-y border-dashed border-slate-400 py-3">
        {rows.map(([name, price]) => (
          <div key={name} className="flex justify-between gap-3">
            <dt>{name}</dt>
            <dd>{price}</dd>
          </div>
        ))}
      </dl>
      <dl className="mt-3 flex flex-col gap-1">
        {[
          ["CGST 2.5%", "₹17"],
          ["SGST 2.5%", "₹17"],
        ].map(([name, price]) => (
          <div key={name} className="flex justify-between">
            <dt>{name}</dt>
            <dd>{price}</dd>
          </div>
        ))}
        <div className="mt-2 flex justify-between border-t border-slate-900 pt-2 text-sm font-semibold">
          <dt>Total</dt>
          <dd>₹714</dd>
        </div>
      </dl>
      <figcaption className="mt-3 border-t border-dashed border-slate-400 pt-3 text-slate-600">
        <span className="block">Materials for this table: ₹198</span>
        <span className="block font-semibold text-emerald-700">Left after materials: ₹482</span>
      </figcaption>
    </figure>
  );
}
