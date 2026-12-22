import { body, withUser } from "@/lib/finder/respond";
import { importListing } from "@/lib/finder/server";

export const runtime = "nodejs";

/** Quick import: fields the user reviewed. Never fetches the listing page. */
export async function POST(req: Request) {
  return withUser(async (u) => importListing(u.id, await body(req)));
}
