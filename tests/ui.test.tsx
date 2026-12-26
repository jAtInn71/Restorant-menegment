import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PublicHeader } from "@/components/layout/public-header";
import { formatCurrency, formatDateTime, formatDay } from "@/lib/format";
import { addLine, lineKey, setLineQuantity, toOrderLines } from "@/lib/cart";
import { calculateTotals } from "@/lib/money";
import { generateBillPdf } from "@/lib/pdf";

vi.mock("next/navigation", () => ({ usePathname: () => "/demo/owner" }));
vi.mock("@/app/(auth)/actions", () => ({ logoutAction: async () => {} }));
const guest = vi.hoisted(() => ({ language: undefined as string | undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => guest.language && { value: guest.language } }) }));
vi.mock("@/app/[tenantSlug]/(customer)/actions", () => ({ setLanguageAction: async () => {} }));
vi.mock("@/components/cart/cart-count-badge", () => ({ CartCountBadge: () => null }));

it("shows every dashboard link and logout on phones as well as desktops", () => {
  const html = renderToStaticMarkup(
    <DashboardShell title="Demo" navItems={[{ href: "/demo/owner", label: "Dashboard" }, { href: "/demo/owner/menu", label: "Menu" }]}>
      page
    </DashboardShell>,
  );
  const phone = html.match(/<header class="[^"]*sm:hidden[^"]*">.*?<\/header>/)?.[0] ?? "";
  const desktop = html.match(/<aside.*?<\/aside>/)?.[0] ?? "";
  for (const part of [phone, desktop]) {
    expect(part).toContain('href="/demo/owner/menu"');
    expect(part).toContain("Log out");
  }
});

it("offers logout to logged-in customers only, in the guest's language", async () => {
  const render = async (isLoggedIn: boolean) =>
    renderToStaticMarkup(await PublicHeader({ tenantName: "Demo", tenantSlug: "demo", isLoggedIn, takesBookings: false, canLogIn: false }));
  expect(await render(true)).toContain("Log out");
  expect(await render(false)).not.toContain("Log out");
  expect(await render(true)).toContain("हिन्दी");
  guest.language = "hi";
  expect(await render(true)).toContain("लॉग आउट");
  expect(await render(true)).toContain("English");
  guest.language = "nonsense";
  expect(await render(true)).toContain("Log out");
});

it("prints every line of the PDF bill with legible rupee amounts, over several pages if needed", async () => {
  const pdf = await generateBillPdf({
    name: "Demo", header: ["GSTIN: 29ABCDE1234F1Z5"], title: "Tax invoice", meta: ["Bill no: A/26-27/00001"],
    lines: Array.from({ length: 60 }, (_, i) => ({ name: `Dish ${i}`, details: [], quantity: 2, amount: "₹3,000" })),
    rows: [{ label: "CGST 2.5% on ₹3,000", value: "₹75" }], total: "₹3,150", payments: [], footer: "Thanks", fileName: "x.pdf",
  }).text();
  expect(pdf).toContain("(Rs. 3,150) Tj");
  expect(pdf).toContain("(Dish 59) Tj");
  expect(pdf).toMatch(/\/Count [2-9]/);
  expect(pdf).not.toContain("\u00b9");
});

it("shows paise as two digits or not at all", () => {
  expect([29.1, 29, "0.05"].map((n) => formatCurrency(n))).toEqual(["₹29.10", "₹29", "₹0.05"]);
});

it("adds money without floating-point drift", () => {
  expect(calculateTotals([{ price: "0.10", quantity: 3, taxRate: 0 }]).subtotal).toBe(30);
  expect(calculateTotals([{ price: "1.15", quantity: 1, taxRate: "0.1000" }])).toMatchObject({ subtotal: 115, tax: 12, total: 127 });
});

it("keeps differently customised dishes as separate cart lines, and never sends prices", () => {
  const pizza = { menuItemId: "p", name: "Pizza", price: 100 };
  let cart = addLine([], { ...pizza, modifierIds: ["a", "b"] });
  cart = addLine(cart, { ...pizza, modifierIds: ["b", "a"] }, 2);
  cart = addLine(cart, { ...pizza, note: "no onion" });
  expect(cart.map((l) => l.quantity)).toEqual([3, 1]);
  expect(setLineQuantity(cart, lineKey(cart[1]), 500)[1].quantity).toBe(99);
  expect(setLineQuantity(cart, lineKey(cart[0]), 0)).toHaveLength(1);
  expect(JSON.stringify(toOrderLines(cart))).not.toContain("price");
});

it("shows times in the restaurant's time zone", () => {
  expect(formatDateTime("2026-01-01T20:00:00Z", "Asia/Kolkata")).toMatch(/2 Jan 2026.*01:30/);
  expect(formatDay("2026-01-02")).toBe("2 Jan");
});
