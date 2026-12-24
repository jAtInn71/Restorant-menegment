import { readStored } from "@/lib/storage";

/** Menu photos. Names are random and never reused, so browsers may keep them for good. */
export async function GET(_request: Request, { params }: { params: Promise<{ file: string[] }> }) {
  const stored = await readStored(`menu/${(await params).file.join("/")}`);
  if (!stored) return new Response("Not found", { status: 404 });
  return new Response(stored.body, {
    headers: {
      "Content-Type": stored.type,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
