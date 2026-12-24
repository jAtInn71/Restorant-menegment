"use server";

import { redirect } from "next/navigation";
import { requireLimit } from "@/db/queries/rate-limit";
import { changePassword, checkTwoStep, disableTwoStep, enableTwoStep, endLogins } from "@/db/queries/users";
import { db } from "@/db";
import type { FormActionState } from "@/lib/action-state";
import { auth, signOut } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { runAction } from "@/lib/run-action";
import { passwordSchema } from "@/lib/validation";

async function me() {
  const session = await auth();
  if (!session?.user) redirect("/login?callbackUrl=/account");
  return session.user;
}

export async function changePasswordAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const user = await me();
  const next = passwordSchema.safeParse(formData.get("next"));
  if (!next.success) return { fieldErrors: { next: next.error.issues[0].message } };
  const result = await runAction(async () => {
    await requireLimit(`password:${user.id}`, 10, 15);
    await changePassword(user.id, String(formData.get("current") ?? ""), next.data);
  });
  if (result.error) return result;
  await signOut({ redirectTo: "/login" });
}

export async function logoutEverywhereAction() {
  await endLogins(db, (await me()).id);
  await signOut({ redirectTo: "/login" });
}

export type TwoStepState = (NonNullable<FormActionState> & { codes?: string[] }) | undefined;

export async function enableTwoStepAction(_prev: TwoStepState, formData: FormData): Promise<TwoStepState> {
  const user = await me();
  let codes: string[] = [];
  const result = await runAction(async () => {
    await requireLimit(`code:${user.id}`, 10, 15);
    codes = await enableTwoStep(user.id, String(formData.get("code") ?? "").trim());
  });
  return result.error ? result : { ok: true, codes };
}

export async function disableTwoStepAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const user = await me();
  const result = await runAction(async () => {
    if (user.platformRole) throw new AppError("Platform staff must keep two-step login on");
    await requireLimit(`code:${user.id}`, 10, 15);
    if (!(await checkTwoStep(user.id, String(formData.get("code") ?? "")))) throw new AppError("That code is not right");
    await disableTwoStep(db, user.id);
  });
  if (result.error) return result;
  redirect("/account");
}
