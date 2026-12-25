// Every SMS and WhatsApp text guests can get. In India each text must be
// approved before it may be sent (DLT for SMS, a template for WhatsApp), so
// these exact words are what to register. {1}, {2} … are filled in when sending.

export const MESSAGE_TEXTS = {
  login_code: "{1} is your login code for {2}. It works for 10 minutes. Do not share it with anyone.",
  order_received: "{1} has received your order {2} for Rs {3}. Follow it here: {4}",
  order_ready: "Your order {2} at {1} is ready. Details: {3}",
  order_on_way: "Your order {2} from {1} is on its way. Details: {3}",
  order_cancelled: "Your order {2} at {1} was cancelled. Details: {3}",
  booking_confirmed: "Your table at {1} is booked for {2}, {3} people. See or cancel it here: {4}",
  booking_waiting: "You are on the waiting list at {1} for {2}, {3} people. We send a message when there is a table: {4}",
  booking_cancelled: "Your booking at {1} for {2} was cancelled. Details: {3}",
} as const;

export type MessageKind = keyof typeof MESSAGE_TEXTS;
export const MESSAGE_KINDS = Object.keys(MESSAGE_TEXTS) as [MessageKind, ...MessageKind[]];

export const fillText = (kind: MessageKind, params: string[]) =>
  MESSAGE_TEXTS[kind].replace(/\{(\d)\}/g, (_, n) => params[Number(n) - 1] ?? "");
