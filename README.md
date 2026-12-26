# Restaurant management

Next.js and Postgres app for restaurants: online menu, table and takeaway orders, kitchen screen, GST bills, payments, cash shifts and day reports, table QR codes, online payment, delivery and table bookings, plus materials: stock, suppliers, purchases, recipes with dish cost, waste and stock counts. Suppliers can join for free and answer orders online. One installation serves several restaurants with several outlets each. Restaurants sign up by themselves, get a trial and pay for a plan; the platform team works under `/admin`. The roadmap is in [docs/PLAN.md](docs/PLAN.md). How data moves from page to page is in [docs/DATA-FLOW.md](docs/DATA-FLOW.md).

## Getting Started

You need Node.js and Docker.

```bash
npm install
cp .env.example .env.local   # then set AUTH_SECRET
npm run db:up                # start Postgres in Docker (localhost:5435)
npm run db:migrate           # create the tables
npm run db:seed              # sample restaurant and logins
npm run db:demo-seed         # optional: more dishes, tables, orders, materials and recipes
npm run dev
```

After pulling new code, run `npm run db:migrate` again.

```bash
npm test             # needs Postgres running; uses its own resm_test database
npm run typecheck
npm run lint
```

Without keys nothing leaves your computer: payments run in test mode, and mails and phone messages appear at [/dev/mail](http://localhost:3000/dev/mail).

`npm run db:down` stops Postgres; the data stays in the `resm_postgres_data` Docker volume.

Open [http://localhost:3000](http://localhost:3000). `npm run db:seed` prints the sample logins.

## Who sees what

| Role | Screens |
| --- | --- |
| Owner | Everything, including outlets, team, activity and settings |
| Manager | Tables, kitchen, cash, reports, menu, recipes and all materials screens; may remove items, void bills, refund, approve stock counts, and approve purchase orders up to the limit in settings |
| Cashier | Tables, bills, payments and their shift; discounts up to the limit in settings |
| Waiter | Tables, orders and the kitchen screen |
| Kitchen | Kitchen screen and writing down waste |
| Store keeper | Stock, suppliers, purchases, waste and stock counts |
| Accountant | Day reports, stock and purchases of every outlet, read only; salaries and the accounting export |
| Driver | Only the deliveries given to them |

Everyone can clock in and out under **Attendance**. Owners and managers see and correct the days of all people. Only owners and accountants see salaries.

Suppliers have accounts of their own, under `/supplier`. **Owners** of a supplier company manage products, prices, terms and their team; **staff** handle orders, deliveries, invoices and payments.

## Platform admin

Sign up like everyone else, then make yourself the first admin:

```bash
npm run platform:admin -- name@example.com
```

Open `/admin`. You are asked to switch on two-step login first. Keep the recovery codes. Other staff get a role under **People**.

| Role | Can do |
| --- | --- |
| Super admin | Everything, including approval, suspending, settings, announcements, history and platform staff |
| Support | Restaurants, questions, people, support view (look, not change) |
| Finance | Plans, invoices, payments, refunds |
| Sales | Demo requests, longer trials, checking papers |

## How a subscription works

Trial, then a paid plan by month or year. An unpaid account is first **overdue** (everything works), then **read-only** (open orders can be finished, nothing new). Paying opens it again at once. Prices and limits are under **Plans**; trial days, extra days, company details and GST are under **Settings**.

## Online ordering

- **Table QR:** print the codes under **Table setup**, on the live website. Codes printed from your own computer lead to `localhost`.
- **Online payment:** each restaurant connects its own Razorpay account under **Online payment**. That page shows its webhook address, `https://<your domain>/api/webhooks/razorpay/<restaurant id>`. The owner's secrets are stored encrypted with `AUTH_SECRET`: changing that means entering them again.
- **Delivery:** add areas under **Delivery areas** and invite colleagues with the role Driver.
- **Bookings:** switch on under **Bookings**, then **Online booking**. The page for guests is `/<restaurant>/book`.

### Messages to phones

The texts are in `src/lib/message-texts.ts`. Register exactly these words: for SMS on a DLT portal and at MSG91, for WhatsApp as templates in Meta's business manager, under the same names. `{1}`, `{2}` are the changing parts: write them as `##VAR1##`, `##VAR2##` at MSG91 and as `{{1}}`, `{{2}}` at Meta. Then fill in:

| Setting | Example |
| --- | --- |
| `MSG91_AUTH_KEY` (secret) | from MSG91 |
| `MSG91_TEMPLATES` | `login_code:65ab…,order_ready:65ac…` |
| `WHATSAPP_TOKEN` (secret) | from Meta |
| `WHATSAPP_PHONE_ID` | from Meta |
| `WHATSAPP_TEMPLATES` | `order_received,order_ready` |

A text that is not listed is not sent. Without `login_code`, logging in by phone is off.

## How stock works

1. Add materials under **Stock** and enter what is on the shelf today.
2. Give each dish a recipe under **Recipes & profit**. A dish without a recipe can be sold, but takes no stock.
3. Add what you buy under **Purchases**, with an order or directly.
4. Stock goes down when the kitchen starts a dish. Write down waste as it happens.
5. Do a **Stock count** regularly. **Stock report** then shows what is missing.

Stock is never typed over: every change is a line in `stock_movements`, which the database refuses to change or delete.

## Ordering online from suppliers

1. Restaurant: open a supplier under **Suppliers** and press **Connect**. Send the link to them; it works once, for 14 days.
2. Supplier: open the link, make an account, fill in **Company details** and add **Products**. Private prices and the credit limit are under **Restaurants**.
3. Restaurant: under **Products and prices**, say which of your materials each product is.
4. Write a purchase order as usual. **Send** now reaches the supplier, who accepts, changes or rejects it.
5. When goods come, receive them on the purchase order page. That updates stock and the supplier's order.

Invoices, credit notes and payments are on the supplier's **Statement**. The app only records payments between the two; it does not move money.

## Loyalty points

Switch on under **Loyalty points**: how many points a guest gets per ₹100, what a point is worth, and from how many points they can be used. Points belong to a phone number and count once the order is paid. Staff write the number on the order page. Guests can use points themselves only after logging in with a code sent to that number.

## Central kitchen

1. A prepared material (for example gravy) gets a recipe under **Batches**, **Recipe**.
2. **Make** takes the ingredients out of stock and adds the prepared material at its real cost.
3. Send materials to another outlet under **Transfers**. The other outlet writes down what arrived; what is missing is waste on the way.

## Salary and accounting export

- **Salary:** monthly, daily or hourly pay, minus advances. The app works out and records the pay; it does not send money, and does not work out PF, ESI or tax.
- **Accounting export:** bills, payments, purchases and salaries as CSV files, and vouchers for Tally as XML. Try the Tally file on a copy of your company first, together with your accountant.

## API

Make a key under **API keys**. It is shown once and can only read. Example:

```bash
curl -H "Authorization: Bearer resm_..." "https://<your domain>/api/v1/orders?day=2026-12-31"
```

Addresses: `outlets`, `menu`, `orders`, `bills`, `stock`. With more than one outlet add `&outlet=<id>`. At most 60 requests a minute. Names, phone numbers and addresses of guests are never given out.

## Languages

Guest pages are in English and Hindi. The texts are in `src/lib/i18n.ts`; a new language is one more list there. Dish names stay as typed. Staff pages and bills are in English.

## Working without internet

If the connection drops, staff can still take orders. An order is kept on that device, shown at the top of every staff page, and sent by itself when the connection is back. The kitchen does not see it until then, so tell them. Bills, payments and the kitchen screen need a connection.

Open a staff page once on each device while online, so that the screen for offline orders is stored. This needs the live website (https); it is off while developing.

## Access rules

The rules are in `src/lib/permissions.ts`. Managers, cashiers, waiters, kitchen staff and store keepers only reach the outlets they are assigned to.

## Live server

You need a server with Docker, a domain that points to it, and ports 80 and 443 open.

```bash
sh deploy/setup.sh     # once: makes deploy/live.env and the files in deploy/secrets
```

Fill in `deploy/live.env` and paste the keys into the files in `deploy/secrets`. Neither is ever committed. Then:

```bash
docker compose -f docker-compose.prod.yml --env-file deploy/live.env up -d --build
```

The same command brings a new version live. It also updates the database and gets the HTTPS certificate.

First admin, after signing up on the site:

```bash
docker compose -f docker-compose.prod.yml --env-file deploy/live.env run --rm migrate npm run platform:admin -- name@example.com
```

In your own Razorpay account (restaurants paying you), set the webhook to `https://<your domain>/api/webhooks/razorpay`.

**Backups** are made every night at 3:00 and tested by restoring each one. Set `BACKUP_REMOTE_…` as well, or they are lost together with the server. Make one now, list them, go back to one:

```bash
docker compose -f docker-compose.prod.yml --env-file deploy/live.env exec backup with-secrets backup now
```

```bash
sh deploy/restore.sh
```

```bash
sh deploy/restore.sh 2026-12-24_030000
```

Keep a copy of `deploy/live.env` and `deploy/secrets` in a safe place outside the server. They are not in the backup.

**Watching it:** let an uptime service open `https://<your domain>/api/health` every few minutes. **System health** in the admin area shows errors, mails, phone messages, jobs and backups.

**Test environment:** use a second folder or server with its own `live.env`, its own secrets, other domain and Razorpay test keys. On the same server also set other ports, and add `-p resm-test` to every `docker compose` command (`PROJECT=resm-test` before `deploy/restore.sh`).
