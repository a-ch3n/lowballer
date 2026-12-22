import { withUser } from "@/lib/finder/respond";
import { loadSample, removeSample } from "@/lib/finder/server";

export const runtime = "nodejs";

/** Load clearly-marked sample listings and saved searches. */
export async function POST() {
  return withUser((u) => loadSample(u.id));
}

/** Remove every sample listing and saved search in one go. */
export async function DELETE() {
  return withUser((u) => removeSample(u.id));
}
