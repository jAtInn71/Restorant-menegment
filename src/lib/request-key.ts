/** crypto.randomUUID() is missing on plain-http addresses, which is how tablets often reach a local server. */
export function newRequestKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}
