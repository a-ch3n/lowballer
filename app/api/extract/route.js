import { NextResponse } from "next/server";
import { rateLimit, clientKey } from "@/lib/rateLimit";
import { getCurrentUser } from "@/lib/auth";
import { completeJson, fromAnthropicContent } from "@/lib/ai";
import { extractFields } from "@/lib/ai/schemas";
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
  const ip = clientKey(req);
  const ipLimit = await rateLimit(`appraise-ip:${ip}`, { max: 30, windowMs: 15 * 60 * 1000 });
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

  const user = await getCurrentUser();
  if (user) {
    const u = await rateLimit(`extract-user:${user.id}`, { max: 60, windowMs: 60 * 60 * 1000 });
    if (!u.ok) return NextResponse.json({ error: "rate_limited", detail: "Too many requests — try again in a bit." }, { status: 429 });
  }

  const out = await completeJson({
    task: "extract",
    messages: [{ role: "user", content: fromAnthropicContent(content) || "" }],
    schema: extractFields,
    invalid: { http: 502, body: { error: "extract_failed", detail: "Couldn't read that — try a clearer screenshot or paste more of the listing text." } },
    ctx: { route: "extract", userId: user?.id, ip },
  });
  if (!out.ok) return NextResponse.json(out.failure.body, { status: out.failure.http });
  return NextResponse.json({ fields: out.value });
}
