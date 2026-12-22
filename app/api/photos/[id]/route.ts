import { getCurrentUser } from "@/lib/auth";
import { readPhoto } from "@/lib/storage/photos";

export const runtime = "nodejs";

/** GET /api/photos/:id — a deal photo, to its owner only (private blob). */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const p = await readPhoto(user.id, params.id);
  if (!p) return new Response("Not found", { status: 404 });
  return new Response(p.stream, { headers: { "content-type": p.contentType, "cache-control": "private, max-age=3600" } });
}
