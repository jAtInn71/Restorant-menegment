"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireLimit } from "@/db/queries/rate-limit";
import { closeTicket, openTicket, replyToTicket } from "@/db/queries/support";
import type { FormActionState } from "@/lib/action-state";
import { runAction } from "@/lib/run-action";
import { requireChange } from "@/lib/tenant-context";
import { isUuid } from "@/lib/utils";
import { flattenZodErrors, replySchema, ticketSchema } from "@/lib/validation";

const requireOwner = (slug: string) => requireChange(slug, "administer", { whenUnpaid: true });

export async function openTicketAction(slug: string, _prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const parsed = ticketSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  let id = "";
  const result = await runAction(async () => {
    const { tenant, userId } = await requireOwner(slug);
    await requireLimit(`ticket:${tenant.id}`, 10, 60);
    ({ id } = await openTicket(tenant.id, userId, parsed.data));
  });
  if (result.error) return result;
  redirect(`/${slug}/owner/support/${id}`);
}

export async function replyAction(slug: string, ticketId: string, _prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const parsed = replySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  if (!isUuid(ticketId)) return { error: "This question was not found" };
  return runAction(async () => {
    const { tenant, userId } = await requireOwner(slug);
    await requireLimit(`ticket-reply:${tenant.id}`, 30, 60);
    await replyToTicket(ticketId, { userId, tenantId: tenant.id }, parsed.data.body);
    revalidatePath(`/${slug}/owner/support`, "layout");
  });
}

export async function closeTicketAction(slug: string, ticketId: string): Promise<FormActionState> {
  if (!isUuid(ticketId)) return { error: "This question was not found" };
  return runAction(async () => {
    const { tenant } = await requireOwner(slug);
    await closeTicket(ticketId, tenant.id);
    revalidatePath(`/${slug}/owner/support`, "layout");
  });
}
