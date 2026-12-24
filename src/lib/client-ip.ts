/**
 * The visitor's address. The live server sits behind one proxy, which adds the
 * address it saw at the end; anything before that is the visitor's own claim.
 */
export function clientIp(headers: Headers) {
  return headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
}
