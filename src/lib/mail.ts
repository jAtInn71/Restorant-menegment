// The one place that hands mail to a mail company. Uses the Resend web API;
// another company means changing only this file.

export function mailMode(): "send" | "dev" | "off" {
  if (process.env.EMAIL_API_KEY && process.env.EMAIL_FROM) return "send";
  return process.env.NODE_ENV === "production" ? "off" : "dev";
}

export async function deliver(mail: { id: string; to: string; subject: string; body: string }) {
  const mode = mailMode();
  if (mode === "dev") return;
  if (mode === "off") throw new Error("Email is not set up (EMAIL_API_KEY / EMAIL_FROM missing)");
  const response = await fetch(process.env.EMAIL_API_URL || "https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.EMAIL_API_KEY}`,
      "Content-Type": "application/json",
      // A retry after a lost answer must not send the mail twice.
      "Idempotency-Key": mail.id,
    },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [mail.to], subject: mail.subject, text: mail.body }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Mail company answered ${response.status}: ${(await response.text()).slice(0, 200)}`);
}

/** Links in mail must not trust the address a visitor's browser claims, so the live server has to say its own. */
export function siteUrl(path = "") {
  const base = process.env.APP_URL || (process.env.NODE_ENV === "production" ? "" : `http://localhost:${process.env.PORT || 3000}`);
  if (!base) throw new Error("APP_URL is not set");
  return base.replace(/\/$/, "") + path;
}
