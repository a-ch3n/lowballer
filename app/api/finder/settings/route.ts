import { body, withUser } from "@/lib/finder/respond";
import { saveSettings } from "@/lib/finder/server";

export const runtime = "nodejs";

export async function PUT(req: Request) {
  return withUser(async (u) => ({ settings: await saveSettings(u.id, await body(req)) }));
}
