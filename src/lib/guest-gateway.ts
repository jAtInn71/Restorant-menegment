// Razorpay with a restaurant's own keys, for money that diners pay. Written
// against the web API directly: it needs time limits and the header that makes
// a repeated refund harmless, which the SDK does not offer.

export type GatewayKeys = { keyId: string; keySecret: string };

async function call<T>(keys: GatewayKeys, method: "GET" | "POST", path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString("base64")}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) {
    const description = (answer as { error?: { description?: string } }).error?.description;
    // The same shape as the SDK's errors, for paymentErrorText() and wasRefused().
    throw Object.assign(new Error(description ?? `Razorpay answered ${response.status}`), { statusCode: response.status });
  }
  return answer as T;
}

/** Throws unless Razorpay accepts the keys. */
export const checkKeys = (keys: GatewayKeys) => call(keys, "GET", "/orders?count=1");

export async function createGatewayOrder(keys: GatewayKeys, input: { paise: number; receipt: string; notes: Record<string, string> }) {
  const order = await call<{ id: string }>(keys, "POST", "/orders", {
    amount: input.paise,
    currency: "INR",
    receipt: input.receipt,
    notes: input.notes,
  });
  return order.id;
}

export type GatewayPayment = { id: string; order_id: string | null; status: string; amount: number; currency: string };

export async function getGatewayPayment(keys: GatewayKeys, paymentId: string): Promise<GatewayPayment> {
  const payment = await call<GatewayPayment>(keys, "GET", `/payments/${encodeURIComponent(paymentId)}`);
  if (payment.status !== "authorized") return payment;
  // The bank has said yes but the money is not taken yet; without this it goes back to the guest after a few days.
  return call<GatewayPayment>(keys, "POST", `/payments/${encodeURIComponent(paymentId)}/capture`, {
    amount: payment.amount,
    currency: payment.currency,
  });
}

export async function getPaymentsOfOrder(keys: GatewayKeys, orderId: string) {
  return (await call<{ items: GatewayPayment[] }>(keys, "GET", `/orders/${encodeURIComponent(orderId)}/payments`)).items;
}

export type GatewayRefund = { id: string; amount: number; status: string; notes?: Record<string, string> | [] };

/** Asking again with the same `key` and amount returns the first refund instead of paying twice. */
export const createGatewayRefund = (keys: GatewayKeys, paymentId: string, paise: number, key: string, notes: Record<string, string>) =>
  call<GatewayRefund>(
    keys,
    "POST",
    `/payments/${encodeURIComponent(paymentId)}/refund`,
    { amount: paise, speed: "normal", notes },
    { "X-Refund-Idempotency": key },
  );

export async function getRefundsOfPayment(keys: GatewayKeys, paymentId: string) {
  return (await call<{ items: GatewayRefund[] }>(keys, "GET", `/payments/${encodeURIComponent(paymentId)}/refunds?count=100`)).items;
}
