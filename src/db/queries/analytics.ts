import { sql } from "drizzle-orm";
import { db } from "@/db";

// Every query is parameterized on tenantId, and on one outlet when given.
// "Revenue" always means money received less refunds, taken from the payments
// ledger, and days begin at midnight in the restaurant's own time zone.

const NET = sql`CASE WHEN p.kind = 'payment' THEN p.amount ELSE -p.amount END`;
const inOutlet = (column: "p" | "o", outletId?: string) =>
  outletId ? sql`AND ${sql.raw(column)}.outlet_id = ${outletId}` : sql``;

export type DailyRevenuePoint = { day: string; orderCount: number; revenue: number };

export async function getDailyRevenue(
  tenantId: string,
  timeZone: string,
  days = 30,
  outletId?: string,
): Promise<DailyRevenuePoint[]> {
  const result = await db.execute<{ day: string; order_count: string; revenue: string }>(sql`
    SELECT to_char(p.created_at AT TIME ZONE ${timeZone}, 'YYYY-MM-DD') AS day,
           COUNT(DISTINCT p.order_id) FILTER (WHERE p.kind = 'payment' AND o.payment_status != 'pending') AS order_count,
           SUM(${NET}) AS revenue
    FROM payments p JOIN orders o ON o.id = p.order_id
    WHERE p.tenant_id = ${tenantId} ${inOutlet("p", outletId)}
      AND p.created_at >= (date_trunc('day', now() AT TIME ZONE ${timeZone}) - make_interval(days => ${days - 1}::int))
                          AT TIME ZONE ${timeZone}
    GROUP BY 1
    ORDER BY 1
  `);
  return result.rows.map((row) => ({
    day: row.day,
    orderCount: Number(row.order_count),
    revenue: Number(row.revenue),
  }));
}

export type TopDish = { menuItemId: string | null; name: string; unitsSold: number; revenue: number };

/** Before discounts and tax. */
export async function getTopSellingDishes(tenantId: string, opts: { limit?: number } = {}): Promise<TopDish[]> {
  const result = await db.execute<{
    menu_item_id: string | null;
    name_snapshot: string;
    units_sold: string;
    revenue: string;
  }>(sql`
    SELECT oi.menu_item_id,
           oi.name_snapshot,
           SUM(oi.quantity) AS units_sold,
           SUM(oi.quantity * oi.price_snapshot) AS revenue
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    WHERE oi.tenant_id = ${tenantId}
      AND o.payment_status = 'paid'
      AND oi.status != 'voided'
    GROUP BY oi.menu_item_id, oi.name_snapshot
    ORDER BY revenue DESC
    LIMIT ${opts.limit ?? 10}
  `);
  return result.rows.map((row) => ({
    menuItemId: row.menu_item_id,
    name: row.name_snapshot,
    unitsSold: Number(row.units_sold),
    revenue: Number(row.revenue),
  }));
}

/** All-time figures, or only today's when `todayIn` gives the restaurant's time zone. */
export async function getTenantSummary(tenantId: string, opts: { todayIn?: string; outletId?: string } = {}) {
  const since = opts.todayIn
    ? sql`date_trunc('day', now() AT TIME ZONE ${opts.todayIn}) AT TIME ZONE ${opts.todayIn}`
    : sql`'-infinity'::timestamptz`;
  const result = await db.execute<{
    total_orders: string;
    total_revenue: string;
    unpaid_total: string;
    pending_orders: string;
  }>(sql`
    SELECT
      COUNT(*) FILTER (WHERE o.status != 'cancelled' AND o.created_at >= ${since}) AS total_orders,
      (SELECT COALESCE(SUM(${NET}), 0) FROM payments p
        WHERE p.tenant_id = ${tenantId} ${inOutlet("p", opts.outletId)} AND p.created_at >= ${since}) AS total_revenue,
      COALESCE(SUM(o.total - COALESCE(paid.net, 0)) FILTER (
        WHERE o.payment_status IN ('pending', 'partial', 'failed') AND o.status != 'cancelled' AND o.created_at >= ${since}
      ), 0) AS unpaid_total,
      -- Open orders need attention whichever day they were placed.
      COUNT(*) FILTER (WHERE o.status IN ('pending', 'preparing')) AS pending_orders
    FROM orders o
    LEFT JOIN LATERAL (SELECT SUM(${NET}) AS net FROM payments p WHERE p.order_id = o.id) paid ON TRUE
    WHERE o.tenant_id = ${tenantId} ${inOutlet("o", opts.outletId)}
  `);

  const row = result.rows[0];
  return {
    totalOrders: Number(row?.total_orders ?? 0),
    totalRevenue: Number(row?.total_revenue ?? 0),
    unpaidTotal: Number(row?.unpaid_total ?? 0),
    pendingOrders: Number(row?.pending_orders ?? 0),
  };
}
