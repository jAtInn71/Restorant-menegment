"use server";

import { redirect } from "next/navigation";
import { requireLimit } from "@/db/queries/rate-limit";
import { acceptConnection, findConnectionInvite } from "@/db/queries/supplier-connections";
import { acceptColleagueInvite, createOrganization } from "@/db/queries/supplier-organizations";
import type { FormActionState } from "@/lib/action-state";
import { auth } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { runAction } from "@/lib/run-action";
import { asSupplier } from "@/lib/supplier-context";
import { flattenZodErrors, newOrganizationSchema } from "@/lib/validation";

/** Opens a supplier account, and connects it at once when it came from a restaurant's link. */
export async function openSupplierAction(token: string | null, _: FormActionState, form: FormData): Promise<FormActionState> {
  const user = (await auth())?.user;
  if (!user) redirect("/login?callbackUrl=/supplier");
  const parsed = newOrganizationSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  let id = "";
  const result = await runAction(async () => {
    if (!user.verified || !user.email) throw new AppError("Please confirm your email first");
    await requireLimit(`supplier-account:${user.id}`, 5, 24 * 60);
    if (token && !(await findConnectionInvite(token))) throw new AppError("This link is no longer valid. Ask the restaurant for a new one");
    id = (await createOrganization(user.id, parsed.data)).id;
    if (token) await acceptConnection(token, { organizationId: id, userId: user.id });
  });
  if (result.ok) redirect(token ? `/supplier/${id}` : `/supplier/${id}/company`);
  return result;
}

export async function connectAction(token: string, organizationId: string): Promise<FormActionState> {
  const result = await asSupplier(organizationId, "owner", [organizationId], (actor) => acceptConnection(token, actor));
  if (result.ok) redirect(`/supplier/${organizationId}/customers`);
  return result;
}

export async function joinCompanyAction(token: string): Promise<FormActionState> {
  const user = (await auth())?.user;
  if (!user) redirect(`/login?callbackUrl=${encodeURIComponent(`/supplier/invite/${token}`)}`);
  let id = "";
  const result = await runAction(async () => {
    id = (await acceptColleagueInvite(token, user.id)).organizationId;
  });
  if (result.ok) redirect(`/supplier/${id}`);
  return result;
}
