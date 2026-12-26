# How data flows from page to page

This document shows where each piece of data is entered, where it is saved, and which pages show it next. It describes the app as built in phases 0 to 6. The roadmap is in [PLAN.md](PLAN.md).

**How to read it**

- `/{r}` is the web name of one restaurant, for example `/sample-diner`.
- `/{s}` is the id of one supplier company.
- Names like `orders` are database tables.

**Contents:** [1. The big picture](#1-the-big-picture) · [2. The rule behind every page](#2-the-rule-behind-every-page) · [3. A new restaurant](#3-a-new-restaurant) · [4. Setup](#4-setup-what-the-owner-enters) · [5. A guest orders](#5-a-guest-orders) · [6. Staff, kitchen and bill](#6-staff-kitchen-and-bill) · [7. Online payment](#7-online-payment) · [8. Delivery](#8-delivery) · [9. Bookings](#9-bookings) · [10. Stock](#10-stock-and-recipes) · [11. Purchases and suppliers](#11-purchases-and-suppliers) · [12. Reports](#12-reports) · [13. Platform](#13-platform-admin) · [14. Background work](#14-background-work) · [15. If something looks wrong](#15-if-something-looks-wrong) · [16. Growth features](#16-growth-features)

---

## 1. The big picture

Pages never send data directly to each other. One page saves to the database, and the next page reads it from there.

```mermaid
flowchart LR
  subgraph People
    G[Guest]
    S[Staff]
    O[Owner]
    V[Supplier]
    P[Platform team]
  end
  G --> GP["/{r}/menu, cart, checkout"]
  S --> SP["/{r}/staff"]
  O --> OP["/{r}/owner"]
  V --> VP["/supplier/{s}"]
  P --> PP["/admin"]
  GP --> DB[(One database)]
  SP --> DB
  OP --> DB
  VP --> DB
  PP --> DB
  DB --> BG[Background work]
  BG --> MSG[Mail, SMS, WhatsApp]
```

The most important path in one line:

**Menu → Cart → Order → Kitchen → Bill → Payment → Reports**, and when the kitchen starts cooking: **Recipe → Stock**.

### Data that stays in the browser

Only these small things are kept on the guest's or staff member's device:

| What | Where | Used by |
|---|---|---|
| The guest's cart | Browser storage, one cart per restaurant | Menu, cart, checkout |
| The scanned table | Cookie, for 4 hours | Menu, checkout |
| The outlet a staff member chose | Cookie | All staff pages |
| The guest's language | Cookie | All guest pages |
| Orders taken without a connection | Browser storage, until they are sent | All staff pages |
| The screen for offline orders | Browser cache, live website only | `/{r}/staff/offline` |
| The login | Cookie | All pages that need a login |

---

## 2. The rule behind every page

Every change takes the same way. This keeps restaurants apart from each other.

```mermaid
sequenceDiagram
  actor U as Person
  participant P as Page
  participant A as Server action
  participant C as Checks
  participant D as Database
  U->>P: Fills in a form
  P->>A: Sends the form
  A->>C: Is the input valid? Logged in? Right role, restaurant and outlet? Account paid?
  C-->>A: Yes, or a message for the form
  A->>D: Saves everything together, or nothing
  D-->>P: The page reads the new data
  P-->>U: Shows the result
```

- Restaurant data carries a `tenant_id`. Daily work also carries an `outlet_id`.
- The role is read from `memberships` on every request, so removing a person works at once.
- Guests have no role. Their pages are open, but the server still checks what they send.
- Most important changes are also written to `audit_logs`, shown on `/{r}/owner/activity`.

Code: [tenant-context.ts](../src/lib/tenant-context.ts), [permissions.ts](../src/lib/permissions.ts), [supplier-context.ts](../src/lib/supplier-context.ts), [platform-context.ts](../src/lib/platform-context.ts).

### The first page after login

`/{r}` sends each person to their own first page:

| Role | First page |
|---|---|
| Owner | `/{r}/owner` |
| Manager | `/{r}/manager` |
| Cashier, waiter | `/{r}/staff` |
| Kitchen | `/{r}/staff/kitchen` |
| Store keeper | `/{r}/staff/stock` |
| Accountant | `/{r}/staff/report` |
| Driver | `/{r}/staff/deliveries` |
| Guest | `/{r}/menu` |

---

## 3. A new restaurant

```mermaid
flowchart LR
  A["/signup"] -->|users| B["/onboarding"]
  B -->|"tenants, outlets, memberships, subscriptions"| C["/{r}/owner/setup"]
  C --> D["/{r}/owner"]
  B -.->|"new restaurant to check"| E["/admin/restaurants"]
  E -.->|"approve or refuse"| D
```

| Page | Data entered | Saved in | Next page |
|---|---|---|---|
| `/signup` | Name, email, password | `users`; a link by mail to confirm the address | `/onboarding` |
| `/onboarding` | Name, web name, phone, state, plan | `tenants`, a first `outlets` row, `memberships` (owner), `subscriptions` (trial) | `/{r}/owner/setup` |
| `/{r}/owner/team` | Colleague's email, role, outlets | `invitations` | The colleague opens `/invite/[token]` |
| `/invite/[token]` | Accept | `memberships`, `outlet_members` | `/{r}`, then the first page of the role |
| `/restaurants` | – | Shows `memberships` and `supplier_users` | Any restaurant or supplier company of this person |

---

## 4. Setup: what the owner enters

What is entered here is used by nearly every other page.

| Page | Saved in | Used later by |
|---|---|---|
| `/{r}/owner/settings` | `tenants` (tax, rounding, limits) | Checkout, bills, discounts, purchase approval |
| `/{r}/owner/outlets` | `outlets` | Everything that belongs to one outlet; address and GSTIN on bills |
| `/{r}/owner/menu` | `menu_categories`, `menu_items`, `item_variants` | Guest menu, staff order screen, recipes |
| `/{r}/owner/menu/addons` | `modifier_groups`, `modifiers` | Choices when a dish is ordered |
| `/{r}/owner/tables` | `tables` | Table screen, bookings |
| `/{r}/owner/tables/codes` | Shows the secret code of each table as a QR code | Guest scans it: `/{r}/t/[token]` |
| `/{r}/owner/delivery` | `delivery_areas` | Checkout for delivery |
| `/{r}/owner/payments` | `payment_accounts` (secrets are encrypted) | Online payment |
| `/{r}/owner/subscription` | `subscriptions`, `subscription_invoices`, `tenant_documents` | Decides if the restaurant can make changes; seen by `/admin` |

---

## 5. A guest orders

```mermaid
flowchart LR
  QR["Table QR<br/>/{r}/t/[token]"] -->|"table in a cookie"| M["/{r}/menu"]
  M -->|"dish, size, add-ons"| C["/{r}/cart"]
  C --> K["/{r}/checkout"]
  K -->|"orders, order_items, kitchen_tickets"| O["/{r}/orders/[orderId]"]
  O --> B["/{r}/orders/[orderId]/bill"]
  K -.-> KIT["/{r}/staff/kitchen"]
  K -.-> TAB["/{r}/staff"]
```

| Step | Page | What happens to the data |
|---|---|---|
| 1 | `/{r}/t/[token]` | Finds the table by its secret code and remembers it for 4 hours |
| 2 | `/{r}/menu` | Reads the menu. **Add** puts the dish in the cart, in the browser only |
| 3 | `/{r}/cart` | Changes quantities, still only in the browser |
| 4 | `/{r}/checkout` | Sends dish ids and quantities, name and phone. **The server takes the prices from the menu, not from the browser** |
| 5 | Server | Saves `orders`, `order_items` and one `kitchen_tickets` row together. A table becomes *occupied* |
| 6 | `/{r}/orders/[orderId]` | The cart is emptied. The guest sees the status, and it refreshes by itself |

- Pressing twice makes one order, because each try has its own key.
- Name, price and tax are copied into `order_items`. A later menu change never changes an old order.
- `/{r}/orders` lists all orders of a logged-in guest.

---

## 6. Staff, kitchen and bill

```mermaid
flowchart TD
  T["/{r}/staff<br/>tables and open orders"] --> N["/{r}/staff/new<br/>new order"]
  T --> O["/{r}/staff/orders/[orderId]<br/>one order"]
  N --> O
  O -->|"add dishes"| AD["/{r}/staff/orders/[orderId]/add"]
  AD --> O
  N -->|kitchen_tickets| K["/{r}/staff/kitchen"]
  AD -->|kitchen_tickets| K
  K -->|"preparing, ready"| O
  K -->|"cooking starts"| ST[("stock_movements")]
  O -->|"bills"| B["/{r}/staff/bills/[billId]"]
  O -->|"payments"| SH["/{r}/staff/shift"]
  SH --> R["/{r}/staff/report"]
```

| Page | Who | Data in | Data out |
|---|---|---|---|
| `/{r}/staff` | Waiter, cashier | `tables`, open `orders` | Opens an order or starts a new one |
| `/{r}/staff/new` | Waiter, cashier | Menu | `orders`, `order_items`, `kitchen_tickets` |
| `/{r}/staff/kitchen` | Kitchen | `kitchen_tickets`, `order_items` | New item status; takes stock |
| `/{r}/staff/orders/[orderId]` | Waiter, cashier, manager | One order with everything on it | Discount, `bills`, `payments`, cancel |
| `/{r}/staff/shift` | Cashier | `payments` of this shift | `cash_shifts`: expected cash against counted cash |

### How the status moves

Staff change the status of **dishes**. The status of the **order** follows by itself.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> queued
  queued --> preparing: kitchen starts, stock goes down
  queued --> ready: stock goes down
  preparing --> ready
  ready --> served
  queued --> voided
  preparing --> voided
  ready --> voided
  served --> voided
```

| Order status | When |
|---|---|
| `pending` | Nothing has been started |
| `preparing` | Something is being cooked, but not everything is ready |
| `ready` | Everything is ready or served |
| `completed` | Everything is served **and** the bill is paid. The table goes to *cleaning* |
| `cancelled` | All dishes were removed. The table is free again |

### Rules for money

- First the bill, then the payment. Staff can only take a payment while a cash shift is open.
- A bill fixes the amounts. To change something, void the bill first.
- A payment is never deleted. A mistake makes a second line (`reversal`), and money given back makes a `refund` with a credit note number.
- If a dish is cancelled after cooking started, its materials are counted as **waste**, not put back.

---

## 7. Online payment

```mermaid
sequenceDiagram
  actor G as Guest
  participant P as Order page
  participant S as Server
  participant R as Razorpay
  G->>P: Pay now
  P->>S: Start payment
  S->>S: Works out what is due (online_payments: started)
  S->>R: Makes a payment order
  G->>R: Pays in Razorpay's window
  R-->>P: Done (only a hint)
  R-->>S: Webhook (only a hint)
  S->>R: What was really paid?
  R-->>S: Amount and status
  S->>S: Saves bills and payments, once
  S-->>P: Paid
```

- The money goes directly to the restaurant's own Razorpay account.
- If the browser closes, the webhook or the 5-minute check still finds the payment.
- If the order was cancelled or paid at the counter meanwhile, the money goes back by itself (`returning`, then `returned`).
- Refunds start on `/{r}/staff/orders/[orderId]`.

---

## 8. Delivery

```mermaid
flowchart LR
  A["/{r}/checkout<br/>area and address"] -->|orders| K["/{r}/staff/kitchen<br/>ready"]
  K --> D["/{r}/staff/deliveries"]
  D -->|"give to a driver"| E["Driver: on the way"]
  E -->|"message to the guest"| F["Delivered"]
  F -->|"dishes become served"| G["Completed when paid"]
```

The charge and the smallest order come from `delivery_areas`. The driver, the time it left and the time it arrived are saved on the order itself. Drivers see only their own deliveries.

---

## 9. Bookings

```mermaid
flowchart LR
  A["/{r}/book"] -->|reservations| B["/{r}/book/[bookingId]<br/>booked or waiting"]
  A -.-> C["/{r}/staff/bookings"]
  C -->|"guests arrive"| D["Table occupied"]
  C -->|"cancelled"| W["Next on the waiting list gets the table"]
  D --> E["/{r}/staff"]
```

Staff can also enter bookings themselves on `/{r}/staff/bookings`. When a booking ends or is cancelled, the waiting list is checked again.

---

## 10. Stock and recipes

```mermaid
flowchart TD
  M["/{r}/staff/stock<br/>materials"] --> RE["/{r}/manager/recipes<br/>dish = materials"]
  P["Goods received"] -->|purchase| L[("stock_movements")]
  K["Kitchen starts a dish"] -->|sale| L
  W["/{r}/staff/waste"] -->|waste| L
  C["/{r}/staff/counts<br/>after approval"] -->|count| L
  OP["Opening stock"] -->|opening| L
  RE --> K
  L --> BAL[("stock_balances<br/>stock now")]
  BAL --> M
  L --> SR["/{r}/staff/stock-report"]
  BAL --> PR["Dish cost and profit"]
```

| Page | Entered | Effect on stock |
|---|---|---|
| `/{r}/staff/stock/new` | Material, unit, packs | None yet |
| `/{r}/staff/stock/[materialId]` | What is on the shelf today, warning level | Opening stock goes in |
| `/{r}/manager/recipes/[kind]/[targetId]` | Materials for one dish, size or add-on | None; used when it is cooked |
| `/{r}/staff/kitchen` | Start cooking | Recipe × quantity goes out |
| `/{r}/staff/waste` | Material, quantity, reason | Goes out |
| `/{r}/staff/counts/new` | Counted quantities | None until a manager approves on `/{r}/staff/counts/[countId]` |
| `/{r}/staff/purchases/...` | Goods received | Goes in, with the price paid |

`stock_movements` only gets new lines; the database refuses to change or delete them. `stock_balances` is the total of those lines for each material and outlet.

---

## 11. Purchases and suppliers

### A supplier who is not connected

```mermaid
flowchart LR
  A["/{r}/staff/purchases/new<br/>draft"] --> B["/{r}/staff/purchases/orders/[orderId]<br/>approved, sent"]
  B -->|"print or call"| X[Supplier]
  B -->|"goods arrive"| C["/{r}/staff/purchases/receipts/[receiptId]"]
  C --> S[("Stock goes up")]
  Q["/{r}/staff/purchases/buy<br/>bought without an order"] --> C
```

### Connecting a supplier

| Step | Who | Page | Saved in |
|---|---|---|---|
| 1 | Restaurant | `/{r}/staff/suppliers/[supplierId]` makes a link | `supplier_connections` (invited) |
| 2 | Supplier | `/supplier/join/[token]` accepts | `supplier_organizations`, `supplier_users`, connection becomes *active* |
| 3 | Supplier | `/supplier/{s}/products` | `supplier_products` |
| 4 | Supplier | `/supplier/{s}/customers/[connectionId]` | `supplier_private_prices`, credit limit and payment days |
| 5 | Restaurant | `/{r}/staff/suppliers/[supplierId]/products` says which material each product is | `supplier_product_links` |

After step 5, a new purchase order fills in the pack and the agreed price.

### An order between both sides

Both sides look at the **same** purchase order in the database, each on their own page.

```mermaid
sequenceDiagram
  participant R as Restaurant page
  participant D as Database
  participant S as Supplier page
  R->>D: Send order (purchase_orders)
  D-->>S: New order, also by mail
  S->>D: Accept, change or reject
  D-->>R: Shows the answer
  R->>D: Agree to the change
  S->>D: Delivery note (supplier_deliveries)
  D-->>R: On the way
  R->>D: Accepted and rejected goods (goods_receipts)
  D->>D: Stock goes up
  D-->>S: Shows what was accepted
  S->>D: Invoice or credit note (supplier_bills)
  R->>D: "We paid" (supplier_payments: waiting)
  S->>D: Money came: confirmed
  D-->>R: Statement shows the new balance
```

The invoice can be made before or after the goods are received.

| Data | Restaurant sees it on | Supplier sees it on |
|---|---|---|
| Order | `/{r}/staff/purchases/orders/[orderId]` | `/supplier/{s}/orders/[orderId]` |
| Delivery note | `/{r}/staff/purchases/deliveries/[deliveryId]` | `/supplier/{s}/deliveries/[deliveryId]` |
| Invoice, credit note | `/{r}/staff/purchases/bills/[billId]` | `/supplier/{s}/bills/[billId]` |
| Statement, amount due | `/{r}/staff/suppliers/[supplierId]/account` | `/supplier/{s}/customers/[connectionId]` |

The restaurant sees a delivery only after it has left. Payments here are only written down; the app moves no money between the two.

---

## 12. Reports

Reports enter nothing. They only read what other pages saved.

| Page | Reads | Comes from |
|---|---|---|
| `/{r}/manager` and `/{r}/manager/sales` | `payments`, `orders`, `order_items` | Order page, online payment |
| `/{r}/manager/orders` | `orders` | Checkout, staff orders |
| `/{r}/staff/report` | `bills`, `payments`, `cash_shifts`, cancelled `orders` | Order page, shift page |
| `/{r}/staff/stock-report` | `stock_movements`, `goods_receipts` | Purchases, kitchen, waste, counts |
| `/{r}/manager/recipes` | `recipe_lines`, `stock_balances`, menu prices | Recipes, purchases |
| `/{r}/owner/activity` | `audit_logs` | Important changes on all pages |

**Revenue is money received minus refunds.** An unpaid order is not revenue.

---

## 13. Platform admin

```mermaid
flowchart LR
  L["Home page<br/>demo request"] -->|leads| AL["/admin/leads"]
  D["/{r}/owner/subscription<br/>papers"] -->|tenant_documents| AR["/admin/restaurants/[tenantId]"]
  AR -->|"approve, suspend, trial, price"| T["/{r}"]
  AP["/admin/plans"] -->|plans| SUB["/{r}/owner/subscription"]
  SUB -->|subscription_invoices| AI["/admin/invoices"]
  H["/{r}/owner/support"] <-->|support_messages| AT["/admin/tickets"]
  AS["/admin/suppliers"] -->|"switch off"| SU["/supplier/{s}"]
```

- What `/admin` changes for a restaurant works at once, because every page reads it again.
- An unpaid account becomes read-only: open orders can be finished, but nothing new can be entered.
- What the platform team does is written to `platform_audit` and shown on `/admin/audit`.

---

## 14. Background work

Some data moves without a page. These jobs run inside the app ([jobs.ts](../src/lib/jobs.ts)):

| Every | Job | Reads and writes |
|---|---|---|
| 1 minute | Send mail | `emails`: waiting → sent |
| 1 minute | Send SMS and WhatsApp | `messages`: waiting → sent |
| 5 minutes | Check open online payments | `online_payments`, `payments` |
| 10 minutes | Subscriptions: renew, remind, collect | `subscriptions`, `subscription_invoices` |
| 1 day | Delete old codes, links and logs | `login_codes`, `user_tokens`, `emails`, `messages` |

Pages save a message first and the job sends it later. So an order never fails because the mail service is down.

Pages that show live work load the data again by themselves: kitchen every 5 seconds, tables every 8 seconds, supplier orders every 30 seconds.

---

## 15. If something looks wrong

| You see | Look here first |
|---|---|
| An order is not in the kitchen | Is the right outlet chosen at the top? |
| Stock does not go down | Does the dish have a recipe? Has the kitchen started it? |
| A payment button is missing | Is there a bill? Is a cash shift open? |
| An order stays *ready* | It is completed only when everything is served **and** paid |
| A sale is not in the report | It counts on the day it was paid |
| The supplier did not get the order | Is the supplier *Connected*? Was the order sent, not only approved? |
| Guests get no messages | `/admin/health` shows problems with mail and messages |
| An order was taken but nobody sees it | Does the yellow box at the top of the staff page on that device still show it? |
| Loyalty points are missing | Is there a phone number on the order? Is it paid? |

---

## 16. Growth features

| Page | Saves | Shown next on |
|---|---|---|
| `/{r}/owner/loyalty` | Rules in `tenants`, corrections in `loyalty_entries` | Order pages of staff and guests |
| `/{r}/staff/orders/{id}`, card *Guest* | Name, phone and points on `orders` | Bill, `loyalty_entries` once paid |
| `/{r}/staff/attendance` | `attendance` | Salary |
| `/{r}/staff/salary` | `employees`, `salary_advances`, `salary_payments` | Salary slip, accounting export |
| `/{r}/staff/batches` | `batches`, `stock_movements` | Stock, transfers, stock report |
| `/{r}/staff/transfers` | `stock_transfers`, `stock_movements` | The other outlet, stock report |
| `/{r}/staff/export` | Nothing, it only reads | A file for the accountant |
| `/{r}/owner/api` | `api_keys` (only a fingerprint of the key) | `/api/v1/...` |
| `/{r}/staff/offline` | The device first, then `orders` | Kitchen, tables |

**An order taken offline** has a number of its own from the start. If it is sent twice, the server sees the same number and keeps one. If its table already has an open order, the dishes are added to that. If the server refuses it (a dish was removed), it stays on the device with the reason until somebody decides.

---

## Where the code is

| Part | Folder |
|---|---|
| Pages and their actions | [src/app](../src/app) |
| Reading and saving data | [src/db/queries](../src/db/queries) |
| All tables | [src/db/schema.ts](../src/db/schema.ts) |
| Rules without a database (tax, status, units) | [src/lib](../src/lib) |
