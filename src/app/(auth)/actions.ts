"use server";

import bcrypt from "bcryptjs";
import { AuthError } from "next-auth";
import { signIn } from "@/lib/auth";
import { loginSchema, signupSchema, flattenZodErrors } from "@/lib/validation";
import { findUserByEmail, createUser } from "@/db/queries/users";
import type { FormActionState } from "@/lib/action-state";

export async function loginAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };

  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo: formData.get("callbackUrl")?.toString() || "/",
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return { error: "Invalid email or password" };
    }
    throw error;
  }
}

export async function signupAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const parsed = signupSchema.safeParse({
    displayName: formData.get("displayName"),
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };

  const existing = await findUserByEmail(parsed.data.email);
  if (existing) return { error: "An account with this email already exists" };

  const passwordHash = await bcrypt.hash(parsed.data.password, 10);
  await createUser({
    email: parsed.data.email,
    passwordHash,
    displayName: parsed.data.displayName,
  });

  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo: "/onboarding",
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return { error: "Account created — please log in." };
    }
    throw error;
  }
}
