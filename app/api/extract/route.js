import { NextResponse } from "next/server";
import { rateLimit, clientKey } from "@/lib/rateLimit";
import { callAnthropic, upstreamFailure, responseText, extractJson } from "@/lib/anthropic";
import { parseImages } from "@/lib/vehicleAnalysis";
import { extractionContent } from "@/lib/prompts";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST /api/extract { mode: "car" | "item" | "salvage", text?, images? }
 *  -> { fields }   (same shape the web page's extraction step reads)
 *
 * Reads a listing's details out of screenshots / photos and/or pasted text,
 * with the prompt built here (lib/prompts.js) — the mobile app sends the
 * listing, never a prompt. No web search, not metered, same per-IP budget
 * as /api/appraise.
 */
export async function POST(req) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "Server missing ANTHROPIC_API_KEY" }, { status: 500 });

  const ipLimit = await rateLimit(`appraise-ip:${clientKey(req)}`, { max: 30, windowMs: 15 * 60 * 1000 });
  if (!ipLimit.ok) {
    return NextResponse.json(
      { error: "rate_limited", detail: `Too many requests. Try again in ${Math.ceil(ipLimit.retryAfter / 60)} min.` },
      { status: 429, headers: { "retry-after": String(ipLimit.retryAfter) } }
    );
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const mode = ["car", "item", "salvage"].includes(body?.mode) ? body.mode : "car";
  const photos = parseImages(body?.images);
  if (!photos.ok) return NextResponse.json({ error: "bad_request", detail: photos.error }, { status: 400 });
  const text = typeof body?.text === "string" ? body.text.slice(0, 8000) : "";

  const content = extractionContent({ mode, text, images: photos.images });
  if (!content) return NextResponse.json({ error: "bad_request", detail: "Add a screenshot or the listing text first." }, { status: 400 });

  const res = await callAnthropic({ apiKey, messages: [{ role: "user", content }] });
  if (!res.ok) {
    const f = upstreamFailure(res.status, res.data);
    return NextResponse.json(f.body, { status: f.http });
  }
  const parsed = extractJson(responseText(res.data));
  if (parsed.error) return NextResponse.json({ error: "extract_failed", detail: "Couldn't read that — try a clearer screenshot or paste more of the listing text." }, { status: 502 });
  return NextResponse.json({ fields: parsed.value });
}
