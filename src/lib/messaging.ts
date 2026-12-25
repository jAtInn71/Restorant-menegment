import type { MessageKind } from "@/lib/message-texts";

// The one place that hands messages to an SMS or WhatsApp company. SMS goes
// through MSG91 and WhatsApp through Meta's Cloud API; another company means
// changing only this file. Both refuse any text that was not approved before.

export type Channel = "whatsapp" | "sms" | "test";

/** `MSG91_TEMPLATES` is "login_code:65ab…,order_ready:65ac…": our name and the id MSG91 gave the approved text. */
function smsTemplate(kind: MessageKind) {
  if (!process.env.MSG91_AUTH_KEY) return undefined;
  const pairs = (process.env.MSG91_TEMPLATES ?? "").split(",").map((pair) => pair.trim().split(":"));
  return pairs.find(([name, id]) => name === kind && id)?.[1];
}

/** `WHATSAPP_TEMPLATES` lists the approved texts, which are registered under our own names. */
function hasWhatsapp(kind: MessageKind) {
  if (!process.env.WHATSAPP_TOKEN || !process.env.WHATSAPP_PHONE_ID) return false;
  return (process.env.WHATSAPP_TEMPLATES ?? "").split(",").some((name) => name.trim() === kind);
}

export function messagingConfigured() {
  return !!process.env.MSG91_AUTH_KEY || !!process.env.WHATSAPP_TOKEN;
}

/**
 * How this text would go out, or null when it cannot. Leaving a text out of the
 * settings is also how to save the cost of sending it.
 */
export function channelFor(kind: MessageKind): Channel | null {
  // A login code has to arrive on every phone, so SMS comes first for it.
  if (kind === "login_code" && smsTemplate(kind)) return "sms";
  if (hasWhatsapp(kind)) return "whatsapp";
  if (smsTemplate(kind)) return "sms";
  return !messagingConfigured() && process.env.NODE_ENV !== "production" ? "test" : null;
}

async function post(url: string, headers: Record<string, string>, body: unknown) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`The message company answered ${response.status}: ${text.slice(0, 200)}`);
  return text;
}

/** `phone` is an Indian number of 10 digits. */
export async function deliverMessage(message: { phone: string; kind: MessageKind; params: string[] }): Promise<Channel> {
  const { phone, kind, params } = message;
  const channel = channelFor(kind);
  if (!channel) throw new Error(`The text "${kind}" is not set up for SMS or WhatsApp`);
  if (channel === "sms") {
    const text = await post(
      "https://control.msg91.com/api/v5/flow",
      { authkey: process.env.MSG91_AUTH_KEY! },
      {
        template_id: smsTemplate(kind),
        recipients: [{ mobiles: `91${phone}`, ...Object.fromEntries(params.map((value, i) => [`VAR${i + 1}`, value])) }],
      },
    );
    // Its documentation only shows the good answer, so anything else counts as a failure.
    if (!/"type"\s*:\s*"success"/.test(text)) throw new Error(`MSG91 did not accept it: ${text.slice(0, 200)}`);
  }
  if (channel === "whatsapp") {
    const values = (list: string[]) => list.map((text) => ({ type: "text", text }));
    // Meta writes the words around a login code itself, with a button that copies the code.
    const components =
      kind === "login_code"
        ? [
            { type: "body", parameters: values([params[0]]) },
            { type: "button", sub_type: "url", index: "0", parameters: values([params[0]]) },
          ]
        : [{ type: "body", parameters: values(params) }];
    await post(
      `https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION || "v27.0"}/${process.env.WHATSAPP_PHONE_ID}/messages`,
      { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` },
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: `+91${phone}`,
        type: "template",
        template: { name: kind, language: { code: process.env.WHATSAPP_LANGUAGE || "en" }, components },
      },
    );
  }
  return channel;
}
