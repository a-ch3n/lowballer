import { NextResponse } from "next/server";

import { completeJson } from "@/lib/ai";
import { itemResearch, salvageResearch } from "@/lib/ai/schemas";
import type { ProviderId } from "@/lib/ai/types";
import { computeDeal } from "@/lib/dealMath";
import { itemResearchPrompt, parseItemListing, parseSalvageListing, salvageResearchPrompt } from "@/lib/prompts";
import { parseVehicleRequest, runVehicleAnalysis } from "@/lib/vehicleAnalysis";

export const runtime = "nodejs";
export const maxDuration = 180;

/* Eval gate (ARCHITECTURE-OS.md §3.4). Runs one listing through one forced
   provider and returns the result plus the numbers we compare providers on.
   Disabled unless EVAL_SECRET is set, and requires it in x-eval-secret.
   Driven by scripts/eval/run.mjs. Costs real AI calls. */
export async function POST(req: Request) {
  const secret = process.env.EVAL_SECRET;
  if (!secret || req.headers.get("x-eval-secret") !== secret) return new Response("Not found", { status: 404 });

  const b = (await req.json().catch(() => null)) as any;
  const provider: ProviderId = b?.provider === "qwen" ? "qwen" : "anthropic";
  const ctx = { route: "eval", userId: null, ip: null };
  const started = Date.now();

  if (b?.mode === "car") {
    const v: any = parseVehicleRequest({ listing: b.listing, images: [] });
    if (!v.ok) return NextResponse.json({ ok: false, error: v.error }, { status: 400 });
    const out: any = await runVehicleAnalysis({ listing: v.listing, images: [], ctx, provider });
    const ms = Date.now() - started;
    if (!out.ok) return NextResponse.json({ ok: false, ms, error: out.failure.body });
    const a = out.analysis;
    return NextResponse.json({
      ok: true,
      ms,
      usage: out.usage,
      schemaPass: !a.meta?.retried,
      mid: a.market_value?.mid ?? null,
      comps: a.market_value?.comps?.length ?? 0,
      basis: a.market_value?.basis ?? null,
      verdict: a.verdict,
      flags: (a.red_flags || []).map((f: any) => `${f.severity}: ${f.flag}`),
      deal: computeDeal("car", a, { car: v.listing }),
    });
  }

  const isItem = b?.mode !== "salvage";
  const parsed: any = isItem ? parseItemListing(b?.listing) : parseSalvageListing(b?.listing);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
  const out = await completeJson({
    task: "research",
    provider,
    messages: [{ role: "user", content: isItem ? itemResearchPrompt(parsed.item) : salvageResearchPrompt(parsed.sal) }],
    search: { maxUses: 6 },
    maxTokens: 3000,
    schema: isItem ? itemResearch : salvageResearch,
    invalid: { http: 502, body: { error: "invalid" } },
    ctx,
  });
  const ms = Date.now() - started;
  if (!out.ok) return NextResponse.json({ ok: false, ms, error: out.failure.body });
  const v: any = out.value;
  const c = out.completion;
  const urls = c.urls;
  const compUrls = (v.comps || []).map((x: any) => x.url).filter(Boolean);
  return NextResponse.json({
    ok: true,
    ms,
    usage: { provider: c.provider, model: c.model, tokensIn: c.tokensIn, tokensOut: c.tokensOut, costMicros: c.costMicros, searches: c.searches },
    schemaPass: !out.retried,
    mid: isItem ? v.ebay_sold_mid ?? null : v.rebuilt_resale ?? null,
    comps: (v.comps || []).length,
    compUrlsVerified: compUrls.filter((u: string) => urls.has(u)).length,
    sources: c.sources.length,
    deal: computeDeal(isItem ? "item" : "salvage", v, isItem ? { item: parsed.item } : { sal: parsed.sal }),
  });
}
