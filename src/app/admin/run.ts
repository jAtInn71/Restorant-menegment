import { revalidatePath } from "next/cache";
import type { FormActionState } from "@/lib/action-state";
import { AppError } from "@/lib/errors";
import type { PlatformPermission } from "@/lib/platform";
import { requirePlatform } from "@/lib/platform-context";
import { runAction } from "@/lib/run-action";
import { isUuid } from "@/lib/utils";
import { flattenZodErrors } from "@/lib/validation";
import type { z } from "zod";

/** Every admin action goes through here: who may do it, are the ids real, then refresh the screens. */
export async function change(permission: PlatformPermission, ids: string[], work: (adminId: string) => Promise<unknown>): Promise<FormActionState> {
  const admin = await requirePlatform(permission);
  return runAction(async () => {
    if (!ids.every((id) => typeof id === "string" && isUuid(id))) throw new AppError("This was not found. Load the page again");
    await work(admin.id);
    revalidatePath("/", "layout");
  });
}

export async function changeWith<S extends z.ZodType>(
  permission: PlatformPermission,
  ids: string[],
  schema: S,
  input: unknown,
  work: (adminId: string, data: z.output<S>) => Promise<unknown>,
): Promise<FormActionState> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  return change(permission, ids, (adminId) => work(adminId, parsed.data));
}
