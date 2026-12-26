# Restaurant management platform: product plan

Status, 25 December 2026: **Phases 0 to 5 are built.** Phases 3 to 5 still need your accounts and decisions before real customers can use them (see section 12). Phase 6 (growth, one item at a time) is next. Section 1 describes the app before Phase 0.

**Goal:** a platform you sell to restaurants (B2B). Each restaurant runs its whole business on it: orders, kitchen, billing, staff and materials. You run the platform as admin.

**Priority labels**

- **Must**: a restaurant cannot run a normal day, or you cannot safely sell the product, without it.
- **Should**: expected by most paying restaurants.
- **Later**: valuable once restaurants are using the product.

## Contents

1. What exists today
2. Bugs to fix first
3. Decisions to make
4. Users and permissions
5. Platform admin features
6. Restaurant management features
7. Material management features
8. B2B features
9. Customer features
10. Security, quality and operations
11. Database changes
12. Build order
13. Not in this plan

---

## 1. What exists today

| Area | Working | Missing |
|---|---|---|
| Platform admin | Counts of restaurants and users; activate or deactivate a restaurant | Everything else in section 5 |
| Owner | Dashboard, dishes with photo, add category, tables, add or remove team members | Settings, tax, staff roles, reports, materials |
| Manager | Order list, order status, table status, daily sales chart | Taking an order for a guest, payments, kitchen screen |
| Customer | Menu, cart, guest checkout, order tracking, PDF bill | Online payment, dish options, search, notifications |
| Payments | Some Razorpay code, not connected to any screen | No order can ever be marked as paid |
| Materials | Nothing | Everything in section 7 |

The base is good: every restaurant's data is separated by `tenant_id`, roles are checked on the server, and order prices are calculated on the server.

---

## 2. Bugs to fix first

**All 13 are fixed in Phase 0**, each covered by an automated test in `tests/`.

Found while reading the code for this plan.

| # | Problem | Effect | Where |
|---|---|---|---|
| 1 | Cart quantity is not checked on the server | A modified request can send a negative or fractional quantity and lower the bill | `checkout/actions.ts`, `queries/orders.ts` |
| 2 | Order status changes are not checked | A completed or cancelled order can be moved to any status | `manager/orders/actions.ts` |
| 3 | The PDF bill cannot print ₹ | The amount prints with a wrong character (tested) | `lib/pdf.ts` |
| 4 | Sales days are calculated in UTC | Sales between midnight and 5:30 am India time go to the previous day | `queries/analytics.ts` |
| 5 | Revenue includes unpaid orders | Sales figures are higher than money received | `queries/analytics.ts` |
| 6 | There is no logout button | Unsafe on a shared restaurant computer | All layouts |
| 7 | The dashboard menu is hidden on phones | Owners and managers cannot move between pages on a phone | `dashboard-shell.tsx` |
| 8 | An owner can remove or demote the last owner | The restaurant is locked out | `owner/team/actions.ts` |
| 9 | Restaurant web names are not restricted | A restaurant can take a name such as `admin` or `login`, which clashes with the app's own pages | `lib/validation.ts` |
| 10 | Emails are case-sensitive | One person can create two accounts, or fail to log in | `lib/validation.ts` |
| 11 | "Today's operations" shows all-time numbers | Misleading dashboard | `manager/page.tsx` |
| 12 | Restaurant details and tax cannot be edited after creation | Every restaurant stays on 10% tax | No settings page |
| 13 | The order list loads every order | It becomes slow as orders grow | `queries/orders.ts` |

---

## 3. Decisions to make

Each has a recommendation, so work can start without waiting on all of them.

| # | Decision | Recommendation | Why |
|---|---|---|---|
| A | What does B2B mean here? | **First** sell the software to restaurants by subscription. **Then** add supplier ordering (section 8). | A supplier marketplace needs active restaurants before suppliers will join |
| B | One restaurant or many branches per business? | Add **outlets** (branches) now, even if most customers have one | Stock, staff, tables and orders all belong to a branch. Adding this after stock exists means rewriting it. |
| C | Who receives the diner's online payment? | Money goes **directly to the restaurant's** payment account | If you hold customers' money, extra legal and settlement duties may apply to you |
| D | When is stock reduced? | When the kitchen **starts preparing** the order | A cancelled order that was never cooked should not use stock |
| E | What if stock reaches zero? | **Warn but allow the sale**, and record negative stock | Stock records are often behind reality; blocking a sale loses money |
| F | How is material cost calculated? | **Weighted average cost** | Simple, and easy for owners to understand |
| G | Which country first? | **India** (₹, GST, UPI, FSSAI) | The app already uses ₹, Indian phone numbers and Razorpay |

Tax, invoice and data-privacy rules must be confirmed with a chartered accountant or lawyer before launch.

---

## 4. Users and permissions

Today there are only four levels: platform admin, owner, manager and customer. A real restaurant needs more.

### Platform side (your team)

| Role | Can do |
|---|---|
| Super admin | Everything, including managing other platform staff |
| Support | View restaurants, handle tickets, open a restaurant in support mode |
| Finance | Plans, invoices, payments, refunds |
| Sales / onboarding | Leads, trials, restaurant setup |

### Restaurant side

| Permission | Owner | Manager | Cashier | Waiter | Kitchen | Store keeper | Accountant |
|---|---|---|---|---|---|---|---|
| Settings, subscription, team | Yes | – | – | – | – | – | – |
| Edit menu and prices | Yes | Yes | – | – | – | – | – |
| Mark a dish unavailable | Yes | Yes | Yes | – | Yes | – | – |
| Take orders | Yes | Yes | Yes | Yes | – | – | – |
| Kitchen screen | Yes | Yes | – | View | Yes | – | – |
| Take payment, close the day | Yes | Yes | Yes | – | – | – | – |
| Discount, void, refund | Yes | Yes | With approval | – | – | – | – |
| Stock, purchases, wastage | Yes | Yes | – | – | Wastage only | Yes | View |
| Approve purchase orders | Yes | Up to a limit | – | – | – | – | – |
| Reports | Yes | Own outlet | Own shift | – | – | Stock only | Yes |

Rules: each person is assigned to one or more outlets, the owner can adjust these permissions, and sensitive actions are written to an audit log.

---

## 5. Platform admin features

### 5.1 Restaurant accounts
- **Must** – Restaurant detail page: owner, outlets, plan, usage, last activity, order count.
- **Must** – Search, filter and page through restaurants.
- **Must** – Approval flow: applied → documents checked → approved or rejected with a reason.
- **Must** – Status: trial, active, payment overdue, suspended, closed. Suspension needs a reason.
- **Should** – Documents: GST certificate, FSSAI licence with expiry reminder, PAN, bank proof.
- **Should** – Create a restaurant on behalf of a customer and transfer ownership.
- **Should** – Export a restaurant's data; close an account after a waiting period.

### 5.2 Plans and subscription billing
- **Must** – Create plans: price, monthly or yearly, limits (outlets, staff, orders) and included modules.
- **Must** – Free trial, upgrade, downgrade, cancel.
- **Must** – Automatic collection, GST invoice, failed-payment retry, grace period, then read-only access.
- **Should** – Coupons, custom price for one restaurant, add-ons, manual bank payment entry.
- **Should** – Turn a module on or off for one restaurant.

Example plans (the prices are yours to decide):

| | Starter | Growth | Business |
|---|---|---|---|
| Outlets | 1 | Up to 3 | Custom |
| Orders, billing, kitchen screen | Yes | Yes | Yes |
| Materials and recipes | – | Yes | Yes |
| Central kitchen, transfers, API | – | – | Yes |

### 5.3 Platform dashboard
- **Must** – Active restaurants, new signups, trials ending, subscription income, overdue payments.
- **Should** – Monthly recurring revenue, cancellation rate, trial-to-paid rate, total order value.
- **Should** – Restaurants at risk: no orders for several days, or falling usage.

### 5.4 Users and support
- **Must** – Search users, disable an account, send a password reset, end all sessions.
- **Must** – Platform staff accounts with the roles in section 4.
- **Should** – Support tickets with priority and history.
- **Should** – Support mode: open a restaurant's screens with a reason, a time limit, a visible banner and an audit record.
- **Later** – Help articles and in-app chat.

### 5.5 Platform settings and control
- **Must** – Audit log: who changed what, when, old and new value.
- **Must** – System health: errors, failed payments, failed messages, background jobs.
- **Should** – Announcements and maintenance notices.
- **Should** – Email, SMS and WhatsApp templates.
- **Should** – Master lists shared by all restaurants: units, tax rates, common materials, allergens, starter menus.
- **Later** – Lead tracking, referral partners, resellers.

---

## 6. Restaurant management features

### 6.1 Settings
- **Must** – Name, logo, colour, address, phone, GSTIN, FSSAI number, time zone.
- **Must** – Tax rates, per dish if needed, and whether menu prices include tax.
- **Must** – Bill number format, footer text, round-off.
- **Must** – Opening hours, holidays, and a "stop taking orders" switch.
- **Should** – Service charge (optional and removable), packing charge.

### 6.2 Outlets
- **Must** – Add outlets, each with its own address, tables, staff, stock and bill numbers.
- **Should** – One shared menu, with price and availability changes per outlet.
- **Should** – Compare outlets on one screen.

### 6.3 Menu
- **Must** – Rename, reorder and delete categories (today you can only add them).
- **Must** – Sizes (half or full) and add-ons (extra cheese) with minimum and maximum choices.
- **Must** – Quick "sold out" switch.
- **Should** – Veg, non-veg and egg marks, allergens, spice level.
- **Should** – Combos, time-based menus (breakfast), separate prices for dine-in, takeaway and delivery.
- **Should** – Import from Excel or CSV; copy a menu to another outlet.
- **Later** – Several languages, happy-hour prices.

### 6.4 Taking orders (POS)
- **Must** – Fast staff order screen: choose table, tap dishes, add notes, send to kitchen.
- **Must** – Add items to an open table order (today every order is separate).
- **Must** – Dine-in, takeaway and delivery.
- **Must** – Void an item or cancel an order with a reason and permission.
- **Should** – Move or merge tables; hold an order; serve by course.
- **Later** – Keep working when the internet is down, then sync.

### 6.5 Tables and reservations
- **Must** – Table becomes occupied when an order opens and needs cleaning after payment.
- **Must** – QR code for each table that opens the menu for that table.
- **Should** – Areas (AC, terrace), floor map, waiter per table, time seated.
- **Should** – Reservations and waiting list with confirmation messages.
- **Later** – Reservation deposits.

### 6.6 Kitchen
- **Must** – Kitchen screen with live orders, time waiting, and ready status **per item**.
- **Must** – Kitchen ticket (KOT) number and printing; separate tickets for added and cancelled items.
- **Should** – Send dishes to the right station: tandoor, bar, dessert.
- **Should** – Late-order alert; average preparation time.

### 6.7 Billing and payments
- **Must** – Record cash, UPI, card and part payments; allow several methods on one bill.
- **Must** – GST bill: CGST and SGST split, GSTIN, FSSAI number, continuous bill numbers.
- **Must** – Thermal printer format (58 mm and 80 mm).
- **Must** – Discount by amount or percent, with reason and approval limit.
- **Must** – Full and part refunds, linked to the original payment.
- **Must** – Shift open and close: opening cash, expected cash, counted cash, difference.
- **Must** – Online payment with Razorpay, confirmed by its server message and safe against duplicates.
- **Should** – Split bill by item, person or amount; tips; customer credit accounts.
- A finalised bill is never edited or deleted. Corrections use a credit note or refund.

### 6.8 Staff
- **Must** – Invite by email or phone (today the person must sign up first); roles from section 4.
- **Must** – Short PIN login on shared devices.
- **Should** – Attendance, shift schedule, leave.
- **Should** – Sales, discounts and voids per person.
- **Later** – Salary, advances, tip sharing.

### 6.9 Delivery
- **Should** – Delivery areas, charges, minimum order, own drivers and delivery status.
- **Later** – Swiggy, Zomato and ONDC orders in the same screen. This needs approval from each partner.

### 6.10 Expenses and profit
- **Should** – Record rent, salary, gas, electricity and repairs.
- **Should** – Profit view: sales − material cost − expenses.
- **Later** – Export to Tally or Zoho Books.

### 6.11 Reports
- **Must** – Daily closing: sales, tax, discounts, refunds, payment methods.
- **Must** – Sales by dish, category, hour, order type, outlet and staff.
- **Must** – GST report and CSV or Excel export.
- **Should** – Cancellations, discounts and voids, to catch misuse.
- **Should** – Menu analysis: popular and profitable, popular but low profit, and so on.
- **Should** – Daily summary to the owner by WhatsApp or email.

---

## 7. Material management features

"Material" means anything bought or stored: vegetables, meat, oil, spices, drinks, packaging, cleaning items.

### 7.1 How it works

```
Supplier → Purchase order → Goods received → Stock (+)
                                               │
              Transfer, stock count, wastage ──┤
                                               ▼
Customer order → Kitchen starts → Recipe → Stock (−) → Dish cost and profit
```

**Main rule:** stock is never typed over. Every change is a new line in a stock ledger, with quantity, cost, reason, person and time. Current stock is the total of those lines, so every difference can be explained.

### 7.2 Materials list
- **Must** – Name, code, category, unit, storage place, active or not.
- **Must** – Unit conversion: buy a 25 kg bag, store in kg, use in grams.
- **Must** – Minimum stock and reorder quantity per outlet.
- **Should** – Tax rate, HSN code, barcode, shelf life, usual supplier.
- **Should** – Import from Excel.

### 7.3 Recipes
- **Must** – Materials and quantity for each dish, size and add-on.
- **Must** – Automatic dish cost, profit and food cost percent.
- **Must** – Automatic stock reduction from orders.
- **Should** – Prepared items used inside other dishes (gravy, dough, chutney), made in batches.
- **Should** – Cooking and cleaning loss (1 kg of raw onion gives less than 1 kg usable).
- **Should** – Recipe history, so old orders keep their old cost.

### 7.4 Suppliers
- **Must** – Contact, GSTIN, payment terms, materials supplied and prices.
- **Should** – Price history and comparison between suppliers.
- **Should** – Amount owed, payments made, due dates.
- **Later** – Rating by on-time delivery, quality and price.

### 7.5 Purchasing
- **Must** – Purchase order: draft → approved → sent → partly received → received or cancelled.
- **Must** – Receive goods: actual quantity, price, batch, expiry and rejected quantity.
- **Must** – Direct purchase without an order, for daily market buying.
- **Should** – Kitchen request → store approval → purchase order.
- **Should** – Suggested orders from low stock and recent usage.
- **Should** – Match the order, goods received and supplier bill, and show differences.
- **Should** – Returns to supplier and debit notes.

### 7.6 Stock control
- **Must** – Current stock and value per outlet.
- **Must** – Low-stock alerts.
- **Must** – Wastage with reason: expired, spoiled, burnt, spilled, staff meal, returned.
- **Must** – Stock count: count, compare, approve, adjust.
- **Should** – Batches and expiry alerts; use the earliest expiry first.
- **Should** – Transfer between outlets: sent, in transit, received, difference.
- **Should** – Dish becomes "sold out" when a key material finishes (optional).
- **Later** – Central kitchen, barcode scanning, weighing scale.

### 7.7 Material reports
- **Must** – Stock value, stock movement, purchases by supplier and by material.
- **Must** – **Expected use against actual use.** This is the most important report, because it shows theft, over-serving and waste.
- **Should** – Food cost percent by day, dish and outlet; price-rise alerts; slow-moving stock.

### 7.8 Special cases to handle

| Case | Rule |
|---|---|
| Order cancelled before cooking | No stock change |
| Order cancelled after cooking started | Material cost is recorded as wastage |
| Dish has no recipe | Sale continues; dish appears in a "missing recipe" list |
| Same order processed twice | Stock is reduced only once |
| Two orders use the last item together | Both are recorded; stock may go negative and is flagged |
| Goods received entered wrongly | Reversed with a new entry, never deleted |

---

## 8. B2B features

### Part 1: sell the software to restaurants
- **Must** – Public website with features, prices, demo request and signup.
- **Must** – Guided setup: business details → outlet → tax → menu → tables → staff → first order.
- **Must** – Subscription and invoices (section 5.2), visible to the owner.
- **Should** – Demo account with sample data.
- **Should** – Excel import for menus, materials and suppliers, to help restaurants switch.
- **Later** – Own web address (`order.restaurant.com`), API and webhooks, white label.

### Part 2: connect restaurants and suppliers
- Supplier account with company details, product list, pack sizes and delivery areas.
- Private prices for each restaurant.
- The restaurant's purchase order reaches the supplier, who accepts, changes or rejects it.
- Delivery status, digital delivery note and invoice.
- Goods received in the restaurant updates the supplier's order.
- Credit limit, statement and amount due.
- Later: compare quotes, group buying, supplier ratings, and a platform commission.

Part 2 uses the same purchase orders as section 7.5. Until a supplier joins, the restaurant sends the order by WhatsApp, email or PDF, so section 7 is useful by itself.

### Part 3: restaurants selling to companies
- **Later** – Company accounts with monthly bills, bulk and catering orders, quotations, staff meal plans.

---

## 9. Customer features

- **Must** – Online payment, order for a table by QR, dish options and notes.
- **Must** – Order updates by SMS, WhatsApp or email.
- **Must** – Password reset, and login by phone code.
- **Should** – Search and veg filter, order again, saved addresses, scheduled orders.
- **Should** – Ratings and feedback, sent privately to the owner.
- **Should** – Coupons, loyalty points, birthday offers.
- **Later** – Gift cards, referral rewards, installable app.

---

## 10. Security, quality and operations

### Security
- **Must** – Limit login, signup and order attempts.
- **Must** – Email or phone verification and password reset; stronger passwords.
- **Must** – Two-step login for platform admins and owners.
- **Must** – Disabling a user or removing the admin role takes effect immediately (today it lasts until the login expires).
- **Must** – Automatic tests that one restaurant can never read or change another's data; add PostgreSQL row-level security as a second lock.
- **Must** – Check payment signatures with a constant-time comparison.
- **Must** – Card details never touch this app; Razorpay handles them.
- **Should** – Privacy: consent for marketing, and export or deletion of a customer's data.

### Quality
- **Must** – Automated tests. There are none today. Start with bill totals, tax, stock, permissions and payments.
- **Must** – Calculate money in paise or exact decimals, never in floating-point numbers.
- **Must** – Automatic checks (types, lint, tests, build) on each change.
- **Should** – Live updates for the kitchen and orders, in place of refreshing every 8 seconds.
- **Should** – Hindi and other languages; keyboard and screen-reader support.

### Operations
- **Must** – Daily database backup **and a tested restore**.
- **Must** – Test environment separate from the live one; app in Docker beside Postgres.
- **Must** – Dish photos and documents in cloud storage (today they are on one computer's disk).
- **Must** – Error tracking, uptime alerts, and a background job runner for messages, invoices and alerts.
- **Must** – Database password from a secret store on the live server, not the development password in `docker-compose.yml`.

---

## 11. Database changes

Current `tenants` becomes the business account. A new `outlets` table sits below it, and existing tables and orders are moved to a first default outlet. No current data is lost.

| Group | New tables |
|---|---|
| Structure | `outlets`, `outlet_members`, `role_permissions`, `invitations`, `audit_logs` |
| Platform | `plans`, `subscriptions`, `subscription_invoices`, `tenant_features`, `tenant_documents`, `support_tickets`, `announcements` |
| Menu | `item_variants`, `modifier_groups`, `modifiers`, `outlet_item_settings`, `tax_rates` |
| Orders | `table_sessions`, `kitchen_tickets`, `order_item_modifiers`, `order_status_history` |
| Money | `bills`, `payments`, `refunds`, `discounts`, `cash_shifts`, `expenses`, `webhook_events` |
| Materials | `materials`, `units`, `material_units`, `outlet_material_settings`, `stock_batches`, `stock_movements`, `stock_balances` |
| Recipes | `recipes`, `recipe_versions`, `recipe_lines`, `production_batches` |
| Purchasing | `suppliers`, `supplier_materials`, `purchase_orders`, `purchase_order_lines`, `goods_receipts`, `goods_receipt_lines`, `supplier_bills`, `supplier_payments` |
| Stock work | `stock_counts`, `stock_count_lines`, `stock_transfers`, `stock_transfer_lines`, `wastage_entries` |
| Customers | `customers`, `reservations`, `coupons`, `loyalty_entries`, `feedback` |
| B2B | `supplier_organizations`, `supplier_users`, `supplier_products`, `supplier_connections` |

Rules for all of them:

1. Every restaurant table has `tenant_id`; daily work tables also have `outlet_id`.
2. `stock_movements` only accepts new lines. A unique source key stops the same order from being counted twice.
3. `stock_balances` is a fast total, updated together with the ledger and able to be rebuilt from it.
4. Bills, payments and stock movements are corrected with reversing entries, never deleted.
5. Tables are added in the phase that uses them, not all at once.

---

## 12. Build order

Each phase ends with something usable. Size compares phases with each other; it is not a time estimate.

### Phase 0: Fix the base (small) – done
All 13 bugs in section 2, settings page, logout, phone menu, first automated tests and automatic checks.
**Done when:** every bug has a passing test and an owner can edit restaurant details and tax.

Revenue now counts paid orders only, so a simple "Mark paid" button was added early. Phase 1 replaces it with real payment records (method, part payments, refunds). Until then a paid order cannot be cancelled or set back to unpaid.

### Phase 1: Run a real restaurant day (large)
Outlets, staff roles, invitations, audit log, dish sizes and add-ons, staff order screen, open table orders, kitchen screen, recorded payments, GST bill, shift closing and daily report.
**Done when:** staff can seat a table, add items twice, cook, bill, take part cash and part UPI, and close the shift with matching cash.

**Built.** The whole flow above was run in the browser with separate waiter, kitchen, cashier, accountant and owner logins.

Different from the plan:
- An open order is the table's open check, so there is no `table_sessions` table. Add-ons are stored on the order item, not in `order_item_modifiers`.
- Roles are fixed (store keeper was added in Phase 2). Owners cannot make their own roles.
- The owner copies the invitation link and sends it. The app sends no email yet.

Not built yet, still wanted from sections 2 to 6: PIN login, delivery orders, renaming and sorting categories, cash in and out of the drawer during a shift, online payment, exports for the accountant, a sound for new kitchen orders, moving or merging tables, splitting a bill.

Before real use, ask a CA to check the bill format, tax rates, bill numbers and credit notes.

### Phase 2: Materials (large) – done
Materials, units, suppliers, purchase orders, goods received, stock ledger, recipes, automatic stock reduction, wastage, stock count, alerts and the expected-against-actual report.
**Done when:** buying 10 kg, selling dishes, recording waste and counting stock gives a correct difference, and each dish shows its cost and profit.

**Built.** Run in the browser with separate store keeper, manager, kitchen, waiter and accountant logins: 10 kg of rice bought on one order in two deliveries, dishes cooked, waste written down, one cooked dish cancelled, and a count that was 200 g short. The report showed exactly 200 g missing.

How it works:
- Stock goes down when the kitchen starts a dish, not when it is ordered or paid.
- Cost is the average purchase price per outlet, with tax included. Profit uses the price without tax.
- A count compares with the books at the moment it is handed in, and a manager approves it. Best done while the kitchen is closed.
- A manager approves purchase orders up to a limit in Settings (10,000 at first). An owner has no limit.
- New role: store keeper. Kitchen staff can write down waste but see no costs.

Different from the plan:
- One `recipe_lines` table, without `recipes` and `recipe_versions`. The ledger keeps the quantities and cost each past order had.
- Units are built in (kg, g, l, ml, pcs), so there is no `units` table. Packs such as "Bag = 25 kg" are in `material_units`.
- Waste is a kind of stock movement, not a `wastage_entries` table.
- Purchase orders are printed; the app does not send them.
- Batch and expiry are only written down on the receipt. Stock is not kept per batch.

Not built yet, still wanted from section 7: expiry alerts, prepared items made in batches (gravy, dough), cleaning loss, recipe history screen, transfers between outlets, supplier bills and payments, returns to suppliers, suggested orders, automatic "sold out", Excel import, HSN code and barcode, food cost by day.

For Phase 3: a restaurant that has purchases cannot simply be deleted from the database, because its purchase lines hold on to their materials. Closing an account should hide it, not delete it.

### Phase 3: Sell it to restaurants (large) – built, needs your accounts before launch
Platform admin, plans, trials, subscription billing, approval, support, public website, guided setup, password reset, two-step login, backups and the live server.
**Done when:** a new restaurant can sign up, finish setup, pay and get an invoice without your help, and an unpaid account is limited automatically.

**Built.** Run in the browser: sign up, confirm the email, guided setup up to the first order, choose a plan, pay in test mode, get the invoice, fall behind with paying, become read-only, finish the open order, pay again and work on. On the platform side: approve, answer a question, refund, suspend, look in from support.

How it works:
- The status (trial, active, overdue, read-only, suspended, closed) follows from the dates, so no nightly job can forget it.
- A new restaurant can work at once. You check its papers meanwhile; refusing it switches it off, with your reason.
- Read-only: everything can be seen and open orders can be finished and paid, but new orders and changes are off.
- The outlet and team limits are strict. The order limit only warns, so a busy evening is never stopped.
- An upgrade counts at once, with credit for the days not used. A downgrade starts with the next period.
- An invoice gets its number when it is paid. A refund makes a credit note.
- Automatic payment is announced at least 37 hours before, and tried 3 times.
- Platform staff must use two-step login. Owners can choose it.
- Restaurants that existed before Phase 3 are on the Business plan, free of charge.

Needed from you before launch:
1. Razorpay account with keys, and recurring payments switched on by Razorpay.
2. Mail service (Resend) with your own domain.
3. A server, a domain, and a second place for the backups.
4. Your own prices and limits. The ones in the app are examples (Admin, Plans).
5. Your company name, address and GSTIN (Admin, Settings).
6. A CA to check the invoices, the credit notes, the GST rate and the service code 998314.
7. Terms, privacy and refund pages from a lawyer. The website has none yet.

Not tested, because it needs those accounts: a real Razorpay payment or refund, automatic payment, sending real mail, cloud storage, the second backup place, and a real server on the internet. The live setup did run in Docker on one computer over HTTPS, with a backup and a restore.

Not built yet, still wanted from sections 5, 8 and 10: PostgreSQL row-level security as a second lock (tests check the separation of restaurants), two-step login as a duty for owners, coupons, paid add-ons, creating a restaurant for a customer, data export, FSSAI expiry reminder, message templates, shared master lists, demo account, Excel import, resellers.

### Phase 4: Online ordering (medium) – built, needs accounts before launch
Razorpay for diners, table QR, messages, delivery, reservations and customer login by phone code.
**Done when:** a guest scans, orders and pays, and a repeated payment message never creates a second payment.

**Built.** Run in the browser: scan a table code, order, pay in test mode, refund a part; log in by phone code; order a delivery, give it to a driver, deliver it; book a table.

How it works:
- **Table QR.** Each table has its own secret code. Only somebody who scanned it can order for that table; before, a guest could pick any table from a list. The phone remembers the table for 4 hours. A new code makes the old print useless.
- **Online payment.** Each restaurant connects its own Razorpay account and gets the money directly. The browser and Razorpay's messages are only hints: the app always asks Razorpay what was paid, and counts each payment once.
- Money that is not due any more (order cancelled, or paid at the counter meanwhile) goes back to the guest by itself.
- Online money belongs to no cash shift. It can only be given back online, with a credit note.
- **Delivery.** Areas with a charge, a smallest order and a free amount. Drivers are a new role and see only their own deliveries. Cash they collect is entered by the cashier.
- **Messages.** By WhatsApp or SMS, otherwise by mail to guests with an account.
- **Bookings.** The smallest free table that fits; otherwise the waiting list, which moves up by itself when somebody cancels.
- **Phone login** is for guests only. It never opens an account that has a password.

Needed before launch:
1. A Razorpay account for each restaurant (Setup, Online payment, explains the steps).
2. An SMS company (built for MSG91) and DLT registration of the sender and every text.
3. For WhatsApp: a Meta business account and approval of every text.
4. A CA to check the GST rate on the delivery charge. The app uses the restaurant's own rate.

Not tested, because it needs those accounts: a real Razorpay payment or refund by a guest, and sending a real SMS or WhatsApp message. The login code by WhatsApp and MSG91's error answers are written from documentation only, so try them first; SMS is used for login codes when it is set up.

Not built: Swiggy and Zomato, live position of the driver, bookings past midnight, a deposit for bookings, joining tables for large groups (staff choose a table by hand).

### Phase 5: Supplier network (large) – built, needs real mail before launch
Section 8, part 2.
**Done when:** a supplier receives an order, accepts it with a change, and the delivery updates restaurant stock.

**Built.** Run in the browser with a restaurant login and a supplier login: connect, set a private price and a credit limit, order 10 bags, the supplier offers 8 at a higher price, the restaurant agrees, delivery note, GST invoice, 7 bags accepted and 1 torn bag rejected (stock +175 kg), credit note, payment reported and confirmed. Also a rejected order, written again.

How it works:
- **Connecting.** The restaurant makes a link on the supplier's page and sends it. It works once, for 14 days. An account is free for suppliers. One company can serve many restaurants, and each sees only its own orders and prices.
- **Not connected?** Purchase orders are printed or sent by hand, as before.
- **Products.** The restaurant says which of its materials each product is. Orders then fill in the pack and the agreed price.
- **Answers.** Accept, change or reject. A change counts only after the restaurant agrees. If it makes the order more expensive, the same approval limits apply as for a new order.
- **Deliveries.** Goods are received against the delivery note, at the agreed price. Undoing a receipt opens the delivery again.
- **Invoices.** Made from the delivery note, with GST. Goods that were not accepted are given back with a credit note; an invoice never changes.
- **Credit limit.** Counts what is owed plus what is agreed but not invoiced. The supplier is warned and may accept anyway.
- **Payments.** No money moves through the app. The restaurant writes down what it paid, and it counts after the supplier confirms it.
- **Ending a connection** stops new orders only. Open orders and the account can be finished, and connecting again continues the old account.
- The platform can switch off a supplier company (Admin, Suppliers).

Needed before launch:
1. Real mail (Resend, see Phase 3). Without it suppliers get no mail about new orders and must look in the app.
2. A CA to check the supplier's invoice and credit note, the GST split, and whether e-invoices or e-way bills are needed.
3. Terms for suppliers, from a lawyer.

Not tested: sending real mail.

Not built: compare quotes, group buying, ratings, platform commission, paying suppliers through the app, messages to suppliers by WhatsApp or SMS, returning goods after they were accepted, product import from Excel, a public list of suppliers.

### Phase 6: Growth (add one at a time) – built, except Swiggy and Zomato
Loyalty, central kitchen, attendance and salary, Swiggy and Zomato, offline mode, accounting export, API, more languages.

**Built:**
- **Loyalty.** Points per ₹100, by phone number, counted when the order is paid and taken back with a refund. Used as a discount before tax.
- **Attendance and salary.** Clock in and out, corrections by a manager, monthly, daily or hourly pay, advances, salary slips.
- **Accounting export.** CSV files and Tally vouchers.
- **Central kitchen.** Recipes for prepared materials, batches, and transfers between outlets with loss on the way.
- **API.** Read-only keys for outlets, menu, orders, bills and stock, without guest data.
- **Languages.** Guest pages in English and Hindi, ready for more.
- **Offline mode.** Staff keep taking orders; they are sent once when the connection is back.

**Not built: Swiggy and Zomato.** Both only give access to approved partners. It needs a contract and test accounts from each of them. Until then their orders are entered by hand.

Needed before launch:
1. An accountant tries the Tally file on a copy of a real company.
2. A Hindi speaker reads the guest pages.
3. Offline mode is tried on the restaurant's own tablets, on the live website.

Not built: PF, ESI, tax and bank transfer for salaries, shift planning, offline bills, payments and kitchen screen, staff pages in other languages, an API that can change data.

**Why this order:** materials need reliable orders and outlets, so they follow phase 1. Suppliers need purchase orders and active restaurants, so they follow phases 2 and 3. If you want paying customers sooner, phase 3 can move before phase 2.

**Smallest version to sell:** phases 0, 1 and 3. **With materials as your strong point:** phases 0 to 3.

---

## 13. Not in this plan

- Building your own payment gateway or accounting software. Connect to existing ones.
- Native iPhone and Android apps. The web app is made to work well on phones and tablets first.
- AI forecasting. It needs months of clean sales and stock data first.
