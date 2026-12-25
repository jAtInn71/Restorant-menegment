import { cache } from "react";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { z } from "zod";
import { getMembership, type SupplierActor } from "@/db/queries/supplier-organizations";
import type { FormActionState } from "@/lib/action-state";
import { auth } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { runAction } from "@/lib/run-action";
import type { SupplierRole } from "@/lib/supplier";
import { isUuid } from "@/lib/utils";
import { flattenZodErrors } from "@/lib/validation";

/**
 * Guards every supplier screen and action. Membership is read from the
 * database on each request, so removing someone takes effect at once.
 */
export const requireSupplierAccess = cache(async (organizationId: string, needs: SupplierRole = "staff") => {
  const session = await auth();
  if (!session?.user) redirect("/login?callbackUrl=/supplier");
  const userId = session.user.id;
  const found = isUuid(organizationId) ? await getMembership(organizationId, userId) : null;
  // That page also tells why a company was switched off.
  if (!found || found.organization.suspendedAt) redirect("/restaurants");
  if (needs === "owner" && found.role !== "owner") redirect(`/supplier/${organizationId}`);
  const actor: SupplierActor = { organizationId, userId };
  return { ...found, userId, actor, base: `/supplier/${organizationId}` };
});

/** Every supplier action goes through here: who may do it, are the ids real, then refresh the screens. */
export async function asSupplier(
  organizationId: string,
  needs: SupplierRole,
  ids: string[],
  work: (actor: SupplierActor) => Promise<unknown>,
): Promise<NonNullable<FormActionState>> {
  const { actor } = await requireSupplierAccess(organizationId, needs);
  return runAction(async () => {
    if (!ids.every((id) => typeof id === "string" && isUuid(id))) throw new AppError("This was not found. Load the page again");
    await work(actor);
    revalidatePath("/supplier", "layout");
  });
}

export async function asSupplierWith<S extends z.ZodType>(
  organizationId: string,
  needs: SupplierRole,
  ids: string[],
  schema: S,
  input: unknown,
  work: (actor: SupplierActor, data: z.output<S>) => Promise<unknown>,
): Promise<NonNullable<FormActionState>> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  return asSupplier(organizationId, needs, ids, (actor) => work(actor, parsed.data));
}
