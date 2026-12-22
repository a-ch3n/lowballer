import { body, withUser } from "@/lib/finder/respond";
import { saveSearch } from "@/lib/finder/server";

export const runtime = "nodejs";

export async function POST(req: Request) {
  return withUser(async (u) => saveSearch(u.id, await body(req)));
}
