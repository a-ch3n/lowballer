import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { claimResults } from "@/lib/os/deals";
import { isResultId } from "@/lib/lockedResults";
import { rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const maxDuration = 60;

/** POST /api/deals/claim { resultIds } — after sign-in, moves the results
 *  this device saved in "My deals" into the account as Deals. */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "auth" }, { status: 401 });
  const lim = await rateLimit(`claim-user:${user.id}`, { max: 10, windowMs: 60 * 60 * 1000 });
  if (!lim.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const b = (await req.json().catch(() => null)) as any;
  const ids = Array.isArray(b?.resultIds) ? Array.from(new Set(b.resultIds.filter(isResultId) as string[])).slice(0, 50) : [];
  if (!ids.length) return NextResponse.json({ claimed: 0 });
  return NextResponse.json({ claimed: await claimResults(user.id, ids) });
}
