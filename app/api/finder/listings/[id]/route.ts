import { body, withUser } from "@/lib/finder/respond";
import { updateListing } from "@/lib/finder/server";

export const runtime = "nodejs";

/** Edit details, comps, per-deal costs, or archive / restore. */
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  return withUser(async (u) => updateListing(u.id, params.id, await body(req)));
}
