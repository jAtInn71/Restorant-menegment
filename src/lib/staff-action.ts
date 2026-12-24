import { revalidatePath } from "next/cache";
import type { z } from "zod";
import type { FormActionState } from "@/lib/action-state";
import type { Permission } from "@/lib/permissions";
import { runAction } from "@/lib/run-action";
import { requireOutlet, type ChangeOptions } from "@/lib/tenant-context";
import { flattenZodErrors } from "@/lib/validation";

// Shared by the staff server actions. Everything the browser sends is
// untrusted, including the bound ids: each action checks the person's role and
// outlet, and every query is limited to it. Not a "use server" file, because
// that would publish these helpers as endpoints of their own.

export type StaffContext = Awaited<ReturnType<typeof requireOutlet>>;

export function perform(
  slug: string,
  permission: Permission,
  outletId: string,
  work: (ctx: StaffContext) => Promise<unknown>,
  opts?: ChangeOptions,
) {
  return runAction(async () => {
    await work(await requireOutlet(slug, permission, outletId, opts));
    revalidatePath(`/${slug}`, "layout");
  });
}

export async function submit<T extends z.ZodType>(
  slug: string,
  permission: Permission,
  outletId: string,
  schema: T,
  formData: FormData,
  work: (ctx: StaffContext, data: z.output<T>) => Promise<unknown>,
  opts?: ChangeOptions,
): Promise<FormActionState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  return perform(slug, permission, outletId, (ctx) => work(ctx, parsed.data), opts);
}
