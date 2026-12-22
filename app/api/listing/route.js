import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { clientKey } from "@/lib/rateLimit";
import { scanListing } from "@/lib/os/linkScan";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST /api/listing  { url } -> { listing, text, images, photosSkipped, cached }
 *
 * Loads a Facebook Marketplace listing through the listing-retrieval vendor
 * (see lib/listingFetch.js, lib/os/linkScan.ts) so the client can prefill
 * the appraisal from a pasted link. Not metered — the appraisal that follows
 * is. Gated by LINK_SCAN_MODE (testers / Pro / all). Non-Pro scans
 * (including signed-out, in "all" mode) are capped per IP per day and draw
 * on a shared daily budget. Any failure tells the client to fall back to
 * screenshots.
 */
export async function POST(req) {
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const out = await scanListing({ user: await getCurrentUser(), ip: clientKey(req), url: body.url });
  if (!out.ok) return NextResponse.json(out.body, { status: out.http });
  return NextResponse.json(out.value);
}
