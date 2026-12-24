import { mkdir, unlink, writeFile } from "fs/promises";
import path from "path";

// Single choke point for touching disk. Swapping to S3/Cloudinary later means
// changing only this file — every caller just awaits back a URL string.

const UPLOADS_ROOT = path.join(process.cwd(), "public", "uploads", "menu");
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export async function saveMenuImage(tenantId: string, file: File): Promise<string> {
  const ext = EXTENSION_BY_MIME[file.type];
  if (!ext) throw new Error("Image must be a JPEG, PNG, WebP, or GIF file");
  if (file.size > MAX_FILE_SIZE) throw new Error("Image must be smaller than 5MB");

  const dir = path.join(UPLOADS_ROOT, tenantId);
  await mkdir(dir, { recursive: true });

  const filename = `${crypto.randomUUID()}.${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(path.join(dir, filename), buffer);

  return `/uploads/menu/${tenantId}/${filename}`;
}

export async function deleteMenuImage(url: string): Promise<void> {
  const resolved = path.join(process.cwd(), "public", url);
  if (!resolved.startsWith(UPLOADS_ROOT + path.sep)) return;
  await unlink(resolved).catch(() => {});
}
