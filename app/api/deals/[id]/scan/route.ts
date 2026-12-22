import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { applyScanToDeal, scanListing } from "@/lib/os/linkScan";
import { clientKey } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const maxDuration = 60;

/** POST /api/deals/:id/scan { url?, title? } → reads the deal's Facebook
 *  link (or `url`) and fills in its price, location, listing text and
 *  photos. `title: true` also replaces the deal's title. */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "auth" }, { status: 401 });
  const deal = await prisma.deal.findFirst({ where: { id: params.id, userId: user.id }, select: { id: true, sourceUrl: true } });
  if (!deal) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const b = (await req.json().catch(() => ({}))) as any;
  const url = typeof b?.url === "string" && b.url.trim() ? b.url.trim() : deal.sourceUrl;
  if (!url) return NextResponse.json({ error: "bad_url", detail: "Add the listing's Facebook link first." }, { status: 400 });
  const out = await scanListing({ user, ip: clientKey(req), url });
  if (!out.ok) return NextResponse.json(out.body, { status: out.http });
  await applyScanToDeal(user.id, deal.id, out.value, { title: !!b?.title });
  const l = out.value.listing;
  return NextResponse.json({ ok: true, listing: l, photos: out.value.images.length });
}
