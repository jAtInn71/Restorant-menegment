import { sql } from "drizzle-orm";
import { db } from "@/db";

// Real aggregation queries, replacing the old analyticsService.js which
// generated Math.random() numbers. Every query is parameterized on tenantId.

export type DailyRevenuePoint = { day: string; orderCount: number; revenue: number };

export async function getDailyRevenue(tenantId: string, days = 30): Promise<DailyRevenuePoint[]> {
  const result = await db.execute<{ day: string; order_count: string; revenue: string | null }>(sql`
    SELECT date_trunc('day', created_at)::date AS day,
           COUNT(*) AS order_count,
           COALESCE(SUM(total), 0) AS revenue
    FROM orders
    WHERE tenant_id = ${tenantId}
      AND status != 'cancelled'
      AND created_at >= now() - (${days} || ' days')::interval
    GROUP BY 1
    ORDER BY 1
  `);

  return result.rows.map((row) => ({
    day: row.day,
    orderCount: Number(row.order_count),
    revenue: Number(row.revenue ?? 0),
  }));
}

export type TopDish = { menuItemId: string | null; name: string; unitsSold: number; revenue: number };

export async function getTopSellingDishes(
  tenantId: string,
  opts: { limit?: number; startDate?: Date; endDate?: Date } = {},
): Promise<TopDish[]> {
  const limit = opts.limit ?? 10;
  const start = opts.startDate ?? new Date(0);
  const end = opts.endDate ?? new Date();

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
      AND o.status != 'cancelled'
      AND o.created_at BETWEEN ${start} AND ${end}
    GROUP BY oi.menu_item_id, oi.name_snapshot
    ORDER BY revenue DESC
    LIMIT ${limit}
  `);

  return result.rows.map((row) => ({
    menuItemId: row.menu_item_id,
    name: row.name_snapshot,
    unitsSold: Number(row.units_sold),
    revenue: Number(row.revenue),
  }));
}

export type MonthlyRevenuePoint = { month: string; revenue: number };

export async function getMonthlyRevenue(tenantId: string, months = 12): Promise<MonthlyRevenuePoint[]> {
  const result = await db.execute<{ month: string; revenue: string | null }>(sql`
    SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month,
           COALESCE(SUM(total), 0) AS revenue
    FROM orders
    WHERE tenant_id = ${tenantId}
      AND status != 'cancelled'
      AND created_at >= now() - (${months} || ' months')::interval
    GROUP BY 1
    ORDER BY 1
  `);

  return result.rows.map((row) => ({ month: row.month, revenue: Number(row.revenue ?? 0) }));
}

export async function getTenantSummary(tenantId: string) {
  const result = await db.execute<{
    total_orders: string;
    total_revenue: string | null;
    pending_orders: string;
  }>(sql`
    SELECT
      COUNT(*) AS total_orders,
      COALESCE(SUM(total) FILTER (WHERE status != 'cancelled'), 0) AS total_revenue,
      COUNT(*) FILTER (WHERE status IN ('pending', 'preparing')) AS pending_orders
    FROM orders
    WHERE tenant_id = ${tenantId}
  `);

  const row = result.rows[0];
  return {
    totalOrders: Number(row?.total_orders ?? 0),
    totalRevenue: Number(row?.total_revenue ?? 0),
    pendingOrders: Number(row?.pending_orders ?? 0),
  };
}
