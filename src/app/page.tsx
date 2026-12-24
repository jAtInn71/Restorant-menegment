import type { Metadata } from "next";
import Link from "next/link";
import { requestDemoAction } from "@/app/actions";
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
  { time: "11:00", title: "Open the day", text: "Count the cash drawer once and start the shift." },
  { time: "13:10", title: "Take the order", text: "On a phone at the table: sizes, add-ons and notes. Guests can also order from your own web menu." },
  { time: "13:11", title: "Kitchen sees it", text: "New dishes appear on the kitchen screen or print as a ticket. No shouting, no lost paper." },
  { time: "13:55", title: "Bill in one tap", text: "GST bill with CGST and SGST, discounts, split between cash, UPI and card." },
  { time: "23:30", title: "Close and compare", text: "The day report shows sales, tax and any cash that is missing." },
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
    <div className="bg-white">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-4">
        <p className="text-lg font-semibold">{settings.productName}</p>
        <nav aria-label="Main" className="flex items-center gap-2 text-sm font-medium sm:gap-5">
          <a href="#day" className="hidden hover:underline sm:block">
            What it does
          </a>
          <a href="#prices" className="hidden hover:underline sm:block">
            Prices
          </a>
          <Link href={loggedIn ? "/restaurants" : "/login"} className={buttonVariants("outline", "sm")}>
            {loggedIn ? "My restaurants" : "Log in"}
          </Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid w-full max-w-6xl items-center gap-10 px-4 py-12 sm:py-20 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div>
            <h1 className="max-w-xl text-4xl leading-tight font-semibold tracking-tight text-balance sm:text-5xl">
              Know what every table owes and what every dish costs.
            </h1>
            <p className="mt-5 max-w-lg text-lg text-slate-600">
              Orders, kitchen, GST bills and materials in one place. It runs in the browser of the phones and computers you
              already have.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href={start} className={buttonVariants("primary", "lg")}>
                Try it free for {settings.trialDays} days
              </Link>
              <a href="#demo" className={buttonVariants("outline", "lg")}>
                Ask for a demo
              </a>
            </div>
            <p className="mt-3 text-sm text-slate-500">No card needed. You can stop at any time.</p>
          </div>
          <SampleBill />
        </section>

        <section id="day" className="border-y border-slate-200 bg-slate-50">
          <div className="mx-auto w-full max-w-6xl px-4 py-16">
            <h2 className="text-2xl font-semibold tracking-tight">One working day</h2>
            <ol className="mt-8 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-5">
              {DAY.map((step) => (
                <li key={step.time} className="border-t-2 border-slate-900 pt-3">
                  <p className="font-mono text-sm text-slate-500">{step.time}</p>
                  <h3 className="mt-1 font-semibold">{step.title}</h3>
                  <p className="mt-1 text-sm text-slate-600">{step.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-16 lg:grid-cols-2">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-balance">Where does the paneer go?</h2>
            <p className="mt-3 max-w-md text-slate-600">
              Tell us once what goes into a dish. After that you see how much material should be left, how much really is, and
              what the difference costs you.
            </p>
          </div>
          <ul className="flex flex-col divide-y divide-slate-200 border-y border-slate-200">
            {MATERIALS.map((line) => (
              <li key={line} className="py-3">
                {line}
              </li>
            ))}
          </ul>
        </section>

        <section id="prices" className="border-t border-slate-200 bg-slate-50">
          <div className="mx-auto w-full max-w-6xl px-4 py-16">
            <h2 className="text-2xl font-semibold tracking-tight">Prices</h2>
            <p className="mt-2 text-slate-600">
              Every plan has orders, kitchen, bills, payments, web menu and reports.{settings.gstin && " Prices are without GST."}
            </p>
            <div className="mt-8 grid gap-4 lg:grid-cols-3">
              {plans.map((plan) => (
                <article key={plan.id} className="flex flex-col rounded-[var(--radius-lg)] border border-slate-200 bg-white p-6">
                  <h3 className="font-semibold">{plan.name}</h3>
                  <p className="mt-1 text-sm text-slate-600">{plan.description}</p>
                  <p className="mt-5 text-3xl font-semibold tracking-tight">
                    {plan.monthlyPrice === null ? "Ask us" : formatCurrency(plan.monthlyPrice)}
                    {plan.monthlyPrice !== null && <span className="text-sm font-normal text-slate-500"> a month</span>}
                  </p>
                  <p className="min-h-5 text-sm text-slate-500">
                    {plan.yearlyPrice !== null && `or ${formatCurrency(plan.yearlyPrice)} a year`}
                  </p>
                  <ul className="mt-5 mb-6 flex flex-col gap-2 text-sm">
                    {planFacts(plan).map((fact) => (
                      <li key={fact}>{fact}</li>
                    ))}
                  </ul>
                  {plan.monthlyPrice === null ? (
                    <a href="#demo" className={buttonVariants("outline", "md", "mt-auto")}>
                      Talk to us
                    </a>
                  ) : (
                    <Link
                      href={loggedIn ? `/onboarding?plan=${plan.code}` : `/signup?callbackUrl=${encodeURIComponent(`/onboarding?plan=${plan.code}`)}`}
                      className={buttonVariants("primary", "md", "mt-auto")}
                    >
                      Try {plan.name} free
                    </Link>
                  )}
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="demo" className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-16 lg:grid-cols-2">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">See it with your own menu</h2>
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
        <div className="mx-auto flex w-full max-w-6xl flex-wrap justify-between gap-2 px-4 py-6 text-sm text-slate-500">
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
    <figure className="mx-auto w-full max-w-xs -rotate-1 border border-slate-200 bg-white p-5 font-mono text-xs shadow-lg">
      <p className="text-center text-sm font-semibold">Table 4 · Tax invoice</p>
      <p className="text-center text-slate-500">Example</p>
      <dl className="mt-4 flex flex-col gap-1 border-y border-dashed border-slate-400 py-3">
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
        <div className="mt-2 flex justify-between border-t border-slate-900 pt-2 text-base font-semibold">
          <dt>Total</dt>
          <dd>₹714</dd>
        </div>
      </dl>
      <figcaption className="mt-4 border-t border-dashed border-slate-400 pt-3 text-slate-600">
        <span className="block">Materials for this table: ₹198</span>
        <span className="block font-semibold text-emerald-700">Left after materials: ₹482</span>
      </figcaption>
    </figure>
  );
}
