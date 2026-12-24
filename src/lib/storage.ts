import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { AwsClient } from "aws4fetch";

// Single choke point for uploaded files. With the S3_* settings they go to any
// S3-compatible cloud storage; without them, to a folder on this computer.
// "menu/…" is public. "documents/…" is private and only leaves through a page
// that checks who is asking.

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
const DOCUMENT_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" };
const TYPE_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  pdf: "application/pdf",
};
/** Ids and known endings only, so a key can never point outside the storage. */
const KEY = /^(menu|documents)\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp|gif|pdf)$/;

/** The first bytes, because the type a browser claims proves nothing. */
const SIGNATURES: Record<string, (b: Buffer) => boolean> = {
  "image/jpeg": (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  "image/png": (b) => b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")),
  "image/webp": (b) => b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP",
  "image/gif": (b) => b.toString("latin1", 0, 4) === "GIF8",
  "application/pdf": (b) => b.toString("latin1", 0, 5) === "%PDF-",
};

const root = () => path.resolve(/* turbopackIgnore: true */ process.env.STORAGE_DIR || "storage");

function cloud() {
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY, S3_REGION } = process.env;
  if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY || !S3_SECRET_KEY) return null;
  const aws = new AwsClient({ accessKeyId: S3_ACCESS_KEY, secretAccessKey: S3_SECRET_KEY, region: S3_REGION || "auto", service: "s3" });
  return (key: string, init?: RequestInit) =>
    aws.fetch(`${S3_ENDPOINT.replace(/\/$/, "")}/${S3_BUCKET}/${key}`, { ...init, signal: AbortSignal.timeout(20_000) });
}

async function put(folder: "menu" | "documents", tenantId: string, file: File, types: Record<string, string>, wrongType: string) {
  const extension = types[file.type];
  if (!extension) throw new Error(wrongType);
  if (file.size > MAX_FILE_SIZE) throw new Error("The file must be smaller than 5 MB");
  const body = Buffer.from(await file.arrayBuffer());
  if (!SIGNATURES[file.type](body)) throw new Error(wrongType);

  const key = `${folder}/${tenantId}/${crypto.randomUUID()}.${extension}`;
  const request = cloud();
  if (request) {
    const answer = await request(key, { method: "PUT", body, headers: { "Content-Type": file.type } });
    if (!answer.ok) throw new Error(`Cloud storage answered ${answer.status}`);
  } else {
    const target = path.join(root(), key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, body);
  }
  return { key, type: file.type };
}

export async function readStored(key: string): Promise<{ body: Uint8Array<ArrayBuffer>; type: string } | null> {
  if (!KEY.test(key)) return null;
  const type = TYPE_BY_EXTENSION[key.split(".").at(-1)!];
  const request = cloud();
  if (request) {
    const answer = await request(key);
    if (answer.status === 404) return null;
    if (!answer.ok) throw new Error(`Cloud storage answered ${answer.status}`);
    return { body: new Uint8Array(await answer.arrayBuffer()), type };
  }
  const body = await readFile(path.join(root(), key)).catch(() => null);
  return body && { body: new Uint8Array(body), type };
}

export async function deleteStored(key: string): Promise<void> {
  if (!KEY.test(key)) return;
  const request = cloud();
  // A file that stays behind costs a little space, never correctness.
  if (request) await request(key, { method: "DELETE" }).catch(() => {});
  else await unlink(path.join(root(), key)).catch(() => {});
}

/** Returns the address the photo is shown at. */
export async function saveMenuImage(tenantId: string, file: File): Promise<string> {
  const { key } = await put("menu", tenantId, file, IMAGE_TYPES, "Image must be a JPEG, PNG, WebP, or GIF file");
  return `/uploads/${key}`;
}
export const deleteMenuImage = (url: string) => deleteStored(url.replace(/^\/uploads\//, ""));

export const saveDocumentFile = (tenantId: string, file: File) =>
  put("documents", tenantId, file, DOCUMENT_TYPES, "Upload a PDF, JPEG or PNG file");
