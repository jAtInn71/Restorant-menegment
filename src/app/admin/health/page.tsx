import type { ReactNode } from "react";
import { clearErrorAction, settleProblemAction } from "@/app/admin/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { getMessageHealth } from "@/db/queries/messages";
import { messagingConfigured } from "@/lib/messaging";
import { getErrors, getJobs, getMailHealth, getWebhookProblems } from "@/db/queries/health";
import { formatDateTime } from "@/lib/format";
import { mailMode } from "@/lib/mail";
import { paymentMode } from "@/lib/payments";
import { platformCan } from "@/lib/platform";
import { requirePlatform } from "@/lib/platform-context";

/** Minutes after which something must have gone wrong. */
const LATE: Record<string, number> = { mail: 10, messages: 10, "guest-payments": 20, billing: 40, "clean-up": 50 * 60, backup: 27 * 60 };
const WHAT: Record<string, string> = { mail: "Sending mail", messages: "Sending phone messages", "guest-payments": "Checking guests' online payments", billing: "Invoices and reminders", "clean-up": "Clean-up", backup: "Backup" };

const Line = ({ ok, children }: { ok: boolean; children: ReactNode }) => (
  <li className="flex gap-2">
    <span className={ok ? "text-emerald-700" : "font-semibold text-red-700"}>{ok ? "OK" : "Problem"}</span>
    <span className="min-w-0 break-words">{children}</span>
  </li>
);

export default async function HealthPage() {
  const { role } = await requirePlatform("view");
  const [jobs, errors, mail, problems, texts] = await Promise.all([getJobs(), getErrors(), getMailHealth(), getWebhookProblems(), getMessageHealth()]);
  const pay = paymentMode();
  const post = mailMode();
  const live = process.env.NODE_ENV === "production";
  const { now } = await clock();

  return (
    <div className="flex max-w-4xl flex-col gap-5">
      <PageHeader title="System health" />
      <Card>
        <CardHeader>
          <CardTitle>Now</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col gap-2 text-sm">
            <Line ok={pay !== "off"}>
              Online payments:{" "}
              {pay === "razorpay" ? "Razorpay" : pay === "test" ? "test mode, no real money" : "not set up. Restaurants can only pay by bank transfer"}
            </Line>
            <Line ok={post !== "off" && mail.failed === 0}>
              Mail: {post === "send" ? "sending" : post === "dev" ? "test mailbox, nothing is sent" : "not set up. Nobody gets links or invoices"}.{" "}
              {mail.waiting} waiting, {mail.failed} failed
            </Line>
            <Line ok={texts.failed === 0}>
              Phone messages:{" "}
              {messagingConfigured() ? "sending" : live ? "not set up. Guests get mail if they have an account, and cannot log in by phone" : "test mode, nothing is sent"}.{" "}
              {texts.waiting} waiting, {texts.failed} failed in 7 days
            </Line>
            {Object.entries(LATE).map(([name, minutes]) => {
              const job = jobs.find((j) => j.name === name);
              if (!job) {
                return (
                  <Line key={name} ok={!live}>
                    {WHAT[name]}: has not run yet
                  </Line>
                );
              }
              const late = now - job.startedAt.getTime() > minutes * 60_000;
              return (
                <Line key={name} ok={!late && !job.lastError}>
                  {WHAT[name]}: last {formatDateTime(job.startedAt)}
                  {late && ", which is too long ago"}
                  {job.lastError && `. ${job.lastError}`}
                </Line>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      {problems.length > 0 && platformCan(role, "billing") && (
        <Card>
          <CardHeader>
            <CardTitle>Payments that need a person ({problems.length})</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            {problems.map((p) => (
              <div key={p.eventId} className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 break-words">
                  <p>{p.lastError ?? "Not finished yet"}</p>
                  <p className="text-xs text-slate-500">
                    {p.type}, {p.eventId}, {formatDateTime(p.createdAt)}
                  </p>
                </div>
                <ActionForm action={settleProblemAction.bind(null, p.eventId)} submit="I solved it" size="sm" variant="outline" />
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {mail.troubled.length > 0 && platformCan(role, "support") && (
        <Card>
          <CardHeader>
            <CardTitle>Mail with problems</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            {mail.troubled.map((m) => (
              <p key={m.id} className="break-words">
                {m.subject}, to {m.to}, {m.status}: {m.lastError}
              </p>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Errors in the program ({errors.length})</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {errors.length === 0 && <p className="text-slate-500">None.</p>}
          {errors.map((e) => (
            <div key={e.fingerprint} className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1 break-words">
                <p className="font-mono text-xs">{e.message}</p>
                <p className="text-xs text-slate-500">
                  {e.route}, {e.hits} times, last {formatDateTime(e.lastAt)}
                </p>
              </div>
              {platformCan(role, "manage") && <ActionForm action={clearErrorAction.bind(null, e.fingerprint)} submit="Clear" size="sm" variant="ghost" />}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

/** Read once per request, outside of rendering. */
const clock = async () => ({ now: Date.now() });
