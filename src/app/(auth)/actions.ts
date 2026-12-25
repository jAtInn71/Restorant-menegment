"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import { CredentialsSignin } from "next-auth";
import { auth, signIn, signOut } from "@/lib/auth";
import { getPlatformSettings } from "@/db/queries/platform";
import { sendWaitingMessages } from "@/db/queries/messages";
import { clientIp } from "@/lib/client-ip";
import { AppError } from "@/lib/errors";
import { emailSchema, loginSchema, loosePhoneSchema, passwordSchema, phoneLoginSchema, signupSchema, flattenZodErrors } from "@/lib/validation";
import { requireLimit } from "@/db/queries/rate-limit";
import {
  createUser,
  findUserByEmail,
  getUser,
  hashPassword,
  resetPassword,
  sendLoginCode,
  sendPasswordReset,
  sendVerification,
  verifyEmail,
} from "@/db/queries/users";
import type { FormActionState } from "@/lib/action-state";
import { runAction } from "@/lib/run-action";
import { channelFor } from "@/lib/messaging";
import { findTenant } from "@/lib/tenant-context";

export type LoginState = (NonNullable<FormActionState> & { needsCode?: boolean }) | undefined;

const LOGIN_MESSAGES: Record<string, string> = {
  too_many: "Too many tries. Please wait 15 minutes, or choose a new password",
  disabled: "This account is switched off. Please contact us",
  code_wrong: "That code is not right, or was used already. Wait for the next one",
};

/** Only a page of this site: "//evil.example" would otherwise leave it. */
function localPath(value: FormDataEntryValue | null, fallback: string) {
  const path = value?.toString() ?? "";
  return /^\/(?![/\\])/.test(path) && path !== "/" ? path : fallback;
}

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    code: formData.get("code") || undefined,
  });
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };

  try {
    await signIn("credentials", { ...parsed.data, code: parsed.data.code ?? "", redirectTo: localPath(formData.get("callbackUrl"), "/restaurants") });
  } catch (error) {
    if (!(error instanceof CredentialsSignin)) throw error;
    if (error.code === "code_needed") return { needsCode: true };
    return { error: LOGIN_MESSAGES[error.code] ?? "Invalid email or password", needsCode: error.code === "code_wrong" };
  }
}

/** Always gives the same answer, whether or not anybody uses this number. */
export async function sendCodeAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const phone = loosePhoneSchema.safeParse(formData.get("phone") ?? "");
  if (!phone.success) return { fieldErrors: { phone: phone.error.issues[0].message } };
  return runAction(async () => {
    if (!channelFor("login_code")) throw new AppError("Logging in by phone is not possible right now");
    // Each message costs money and disturbs whoever owns the number.
    await requireLimit(`send-code-ip:${clientIp(await headers())}`, 15, 60);
    await requireLimit(`send-code:${phone.data}`, 3, 15);
    await requireLimit(`send-code-day:${phone.data}`, 10, 24 * 60);
    const slug = localPath(formData.get("callbackUrl"), "").split("/")[1];
    const place = (slug && (await findTenant(slug))?.name) || (await getPlatformSettings()).productName;
    await sendLoginCode(phone.data, place);
    // At once, because someone is waiting. The background job would take up to a minute.
    after(async () => void (await sendWaitingMessages()));
  });
}

export async function phoneLoginAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const parsed = phoneLoginSchema.safeParse({ phone: formData.get("phone"), code: formData.get("code") });
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  try {
    await signIn("phone", { ...parsed.data, redirectTo: localPath(formData.get("callbackUrl"), "/restaurants") });
  } catch (error) {
    if (!(error instanceof CredentialsSignin)) throw error;
    return { error: LOGIN_MESSAGES[error.code] ?? "This code is wrong or too old. Check it, or ask for a new one" };
  }
}

export async function signupAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const parsed = signupSchema.safeParse({
    displayName: formData.get("displayName"),
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  const { email, password, displayName: name } = parsed.data;

  const result = await runAction(async () => {
    await requireLimit(`signup:${clientIp(await headers())}`, 20, 60);
    if (await findUserByEmail(email)) throw new AppError("An account with this email already exists. Log in instead");
    await sendVerification(await createUser({ email, passwordHash: await hashPassword(password), name }));
  });
  if (result.error) return result;
  await signIn("credentials", { email, password, code: "", redirectTo: localPath(formData.get("callbackUrl"), "/onboarding") });
}

export async function logoutAction() {
  await signOut({ redirectTo: "/login" });
}

export async function forgotPasswordAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const email = emailSchema.safeParse(formData.get("email"));
  if (!email.success) return { fieldErrors: { email: "Please enter a valid email" } };
  return runAction(async () => {
    await requireLimit(`forgot-ip:${clientIp(await headers())}`, 20, 60);
    await requireLimit(`forgot:${email.data}`, 4, 60);
    await sendPasswordReset(email.data);
  });
}

export async function resetPasswordAction(token: string, _prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const password = passwordSchema.safeParse(formData.get("password"));
  if (!password.success) return { fieldErrors: { password: password.error.issues[0].message } };
  return runAction(async () => {
    await requireLimit(`reset:${clientIp(await headers())}`, 20, 60);
    await resetPassword(token, await hashPassword(password.data));
  });
}

export async function verifyEmailAction(token: string): Promise<FormActionState> {
  return runAction(() => verifyEmail(token));
}

export async function resendVerificationAction(): Promise<FormActionState> {
  const session = await auth();
  if (!session?.user) return { error: "Please log in first" };
  return runAction(async () => {
    await requireLimit(`verify:${session.user.id}`, 4, 60);
    const user = await getUser(session.user.id);
    if (user && !user.emailVerified) await sendVerification(user);
  });
}
