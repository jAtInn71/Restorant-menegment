import { isOnTeam } from "@/db/queries/memberships";
import { getDocument } from "@/db/queries/restaurants";
import { auth } from "@/lib/auth";
import { platformCan } from "@/lib/platform";
import { readStored } from "@/lib/storage";
import { isUuid } from "@/lib/utils";

/** Business papers: only for the restaurant's own team and for platform staff. */
export async function GET(_request: Request, { params }: { params: Promise<{ documentId: string }> }) {
  const [{ documentId }, session] = [await params, await auth()];
  const doc = session?.user && isUuid(documentId) ? await getDocument(documentId) : null;
  const allowed =
    doc &&
    session?.user &&
    ((platformCan(session.user.platformRole, "sell") && session.user.twoStep) || (await isOnTeam(doc.tenantId, session.user.id, "owner")));
  const stored = allowed ? await readStored(doc.fileKey) : null;
  if (!stored) return new Response("Not found", { status: 404 });
  return new Response(stored.body, {
    headers: {
      "Content-Type": stored.type,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
    },
  });
}
