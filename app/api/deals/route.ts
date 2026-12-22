import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { dealSummary } from "@/lib/os/deals";
import { isState } from "@/lib/os/states";
import { clientKey, rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";

const VERTICALS = ["car", "salvage", "goods", "realestate"];

/** GET /api/deals?state=&vertical=&archived=1 → { deals } (signed in only). */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "auth" }, { status: 401 });
  const q = new URL(req.url).searchParams;
  const state = q.get("state");
  const vertical = q.get("vertical");
  const deals = await prisma.deal.findMany({
    where: {
      userId: user.id,
      ...(isState(state) ? { state } : {}),
      ...(vertical && VERTICALS.includes(vertical) ? { vertical } : {}),
      archivedAt: q.get("archived") === "1" ? { not: null } : null,
    },
    orderBy: { updatedAt: "desc" },
    take: 300,
    include: {
      analyses: { orderBy: { version: "desc" }, take: 1, select: { locked: true, legacyResultId: true } },
      _count: { select: { analyses: true } },
    },
  });
  return NextResponse.json({ deals: deals.map(dealSummary) });
}

/** POST /api/deals { title, vertical, url?, askingCents?, location? } → a
 *  Watching deal, for a listing the user wants to track before analyzing. */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "auth" }, { status: 401 });
  const lim = await rateLimit(`deals-user:${user.id}`, { max: 120, windowMs: 60 * 60 * 1000 });
  if (!lim.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  await rateLimit(`deals-ip:${clientKey(req)}`, { max: 300, windowMs: 60 * 60 * 1000 });

  const b = (await req.json().catch(() => null)) as any;
  const title = typeof b?.title === "string" ? b.title.trim().slice(0, 200) : "";
  if (!title) return NextResponse.json({ error: "bad_request", detail: "Give the deal a title." }, { status: 400 });
  const vertical = VERTICALS.includes(b?.vertical) ? b.vertical : "goods";
  let sourceUrl: string | null = null;
  if (typeof b?.url === "string" && b.url.trim()) {
    try {
      const u = new URL(b.url.trim());
      if (u.protocol === "https:" || u.protocol === "http:") sourceUrl = u.toString().slice(0, 1000);
    } catch {}
  }
  const asking = Number(b?.askingCents);
  const deal = await prisma.deal.create({
    data: {
      userId: user.id,
      vertical,
      state: "watching",
      title,
      sourceType: sourceUrl ? "link" : "paste",
      sourceUrl,
      askingCents: Number.isInteger(asking) && asking > 0 && asking < 1e11 ? asking : null,
      locationText: typeof b?.location === "string" ? b.location.slice(0, 120) : null,
      events: { create: { actor: "user", type: "created", payload: { from: "manual" } } },
    },
    include: { analyses: { take: 0 } },
  });
  return NextResponse.json({ deal: dealSummary(deal) });
}
