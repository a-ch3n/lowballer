import { withUser } from "@/lib/finder/respond";
import { deleteSearch } from "@/lib/finder/server";

export const runtime = "nodejs";

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  return withUser((u) => deleteSearch(u.id, params.id));
}
