import { AppError } from "@/lib/errors";
import type { FormActionState } from "@/lib/action-state";

/** Turns a rule being broken into a message for the form. Bugs and redirects still propagate. */
export async function runAction(work: () => Promise<unknown>): Promise<NonNullable<FormActionState>> {
  try {
    await work();
    return { ok: true };
  } catch (err) {
    if (err instanceof AppError) return { error: err.message };
    throw err;
  }
}
