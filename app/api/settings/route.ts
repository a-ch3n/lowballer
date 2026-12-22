import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { inboundAddress, inboundEnabled, newInboundToken } from "@/lib/os/inbound";
import { rateLimit } from "@/lib/rateLimit";
import { ebayEnabled } from "@/lib/sources/ebay";
import { geocode, mapsEnabled } from "@/lib/sources/maps";

export const runtime = "nodejs";

async function view(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { homeText: true, homeLat: true, inboundToken: true } });
  return {
    home: { text: u?.homeText ?? null, located: u?.homeLat != null },
    inbound: { enabled: inboundEnabled(), address: inboundEnabled() ? inboundAddress(u?.inboundToken) : null },
    sources: { maps: mapsEnabled(), ebay: ebayEnabled(), nhtsa: true },
  };
}

/** GET /api/settings → home location, forwarding address, which sources are on. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "auth" }, { status: 401 });
  return NextResponse.json(await view(user.id));
}

/** PATCH /api/settings { homeText } | { inbound: "create" | "rotate" | "off" } */
export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "auth" }, { status: 401 });
  const lim = await rateLimit(`settings-user:${user.id}`, { max: 30, windowMs: 60 * 60 * 1000 });
  if (!lim.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const b = (await req.json().catch(() => null)) as any;
  const data: Record<string, unknown> = {};
  if (typeof b?.homeText === "string") {
    const t = b.homeText.trim().slice(0, 160);
    const g = t ? await geocode(t) : null;
    Object.assign(data, { homeText: t || null, homeLat: g?.lat ?? null, homeLng: g?.lng ?? null });
  }
  if (b?.inbound === "create" || b?.inbound === "rotate") data.inboundToken = newInboundToken();
  if (b?.inbound === "off") data.inboundToken = null;
  if (!Object.keys(data).length) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  await prisma.user.update({ where: { id: user.id }, data });
  return NextResponse.json(await view(user.id));
}
