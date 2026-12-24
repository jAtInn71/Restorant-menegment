import type { Instrumentation } from "next";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { startJobs } = await import("@/lib/jobs");
  startJobs();
}

/** Shown under System health for platform staff. */
export const onRequestError: Instrumentation.onRequestError = async (err, _request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const { recordError } = await import("@/db/queries/health");
    await recordError({ message: err instanceof Error ? err.message : String(err), route: `${context.routeType} ${context.routePath}` });
  } catch {
    // Most likely the database is what is broken; the server's own log still has the error.
  }
};
