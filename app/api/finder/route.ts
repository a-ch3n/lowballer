import { withUser } from "@/lib/finder/respond";
import { finderHome } from "@/lib/finder/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Everything the Finder home needs: settings, listings with their math, saved searches, summary. */
export async function GET() {
  return withUser((u) => finderHome(u.id));
}
