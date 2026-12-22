import { body, withUser } from "@/lib/finder/respond";
import { ebayComps } from "@/lib/finder/server";
import { rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";

/** eBay ACTIVE asking prices (official Browse API) as comps. */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  return withUser(async (u) => {
    const rl = await rateLimit(`finder_ebay:${u.id}`, { max: 30, windowMs: 60 * 60 * 1000 });
    if (!rl.ok) return { ok: false, http: 429, error: "rate_limited", detail: "Too many eBay lookups — try again in a bit." };
    return ebayComps(u.id, params.id, (await body(req)).query);
  });
}
