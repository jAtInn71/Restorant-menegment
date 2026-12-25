import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

// The 6-digit codes of authenticator apps (RFC 6238: SHA-1, 30 seconds).

const STEP_SECONDS = 30;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function newTotpSecret() {
  let bits = "";
  for (const byte of randomBytes(20)) bits += byte.toString(2).padStart(8, "0");
  return bits.match(/.{5}/g)!.map((five) => ALPHABET[parseInt(five, 2)]).join("");
}

function decodeBase32(text: string) {
  const bits = [...text].map((c) => ALPHABET.indexOf(c).toString(2).padStart(5, "0")).join("");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
}

export const totpStep = (at = Date.now()) => Math.floor(at / 1000 / STEP_SECONDS);

export function totpCode(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", decodeBase32(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

export function sameText(a: string, b: string) {
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
}

/** The time step a code belongs to, allowing a clock that is 30 seconds off. Codes up to `after` were used already. */
export function matchTotp(secret: string, code: string, after: number, now = Date.now()): number | null {
  const current = totpStep(now);
  for (const step of [current, current - 1, current + 1]) {
    if (step > after && sameText(totpCode(secret, step), code)) return step;
  }
  return null;
}

export const totpUri = (secret: string, email: string, product: string) =>
  `otpauth://totp/${encodeURIComponent(product)}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent(product)}`;

/** Stolen database alone must not be enough to make codes, so secrets are encrypted with the server's key. */
function key() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return Buffer.from(hkdfSync("sha256", secret, "", "two-step login secrets", 32));
}

export function seal(text: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

export function unseal(sealed: string) {
  const data = Buffer.from(sealed, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
}

export const newRecoveryCodes = () =>
  Array.from({ length: 8 }, () => randomBytes(5).toString("hex").replace(/(.{5})/, "$1-"));
/** Recovery codes and link tokens are long and random, so a plain fast hash is enough. */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
/** A 6-digit code is quickly guessed from a plain hash, so this one needs the server's key as well. */
export const hashLoginCode = (phone: string, code: string) => createHmac("sha256", key()).update(`${phone}:${code}`).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");
