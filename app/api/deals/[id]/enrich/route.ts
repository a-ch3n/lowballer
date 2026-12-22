import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { enrichDeal } from "@/lib/os/facts";
import { rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const maxDuration = 60;

/** POST /api/deals/:id/enrich → { facts } (VIN, recalls, complaints, pickup
 *  distance, eBay active listings — whichever apply and are configured). */
export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "auth" }, { status: 401 });
  const lim = await rateLimit(`enrich-user:${user.id}`, { max: 60, windowMs: 60 * 60 * 1000 });
  if (!lim.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const facts = await enrichDeal(user.id, params.id);
  if (!facts) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ facts });
}
