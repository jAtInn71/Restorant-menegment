import type { Plan } from "@/db/queries/subscriptions";
import { MODULE_LABELS } from "@/lib/platform";

const upTo = (limit: number | null, one: string, many: string) =>
  limit === null ? `Any number of ${many}` : limit === 1 ? `1 ${one}` : `Up to ${limit.toLocaleString("en-IN")} ${many}`;

/** What a plan gives, in words. The website and the owner's page say the same. */
export const planFacts = (plan: Plan) => [
  upTo(plan.maxOutlets, "outlet", "outlets"),
  upTo(plan.maxStaff, "person on the team", "people on the team"),
  upTo(plan.maxOrders, "order a month", "orders a month"),
  ...plan.modules.map((m) => MODULE_LABELS[m]),
];
