import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { rateLimit, clientKey, dailyBudgetOk } from "@/lib/rateLimit";
import { completeJson, fromAnthropicContent } from "@/lib/ai";
import { anyObject, extractFields, itemResearch, salvageResearch } from "@/lib/ai/schemas";
import { isPro } from "@/lib/entitlements";
import { recordAppraisal } from "@/lib/os/deals";
import { storePhotos } from "@/lib/storage/photos";
import { parseVehicleRequest, runVehicleAnalysis } from "@/lib/vehicleAnalysis";
import { saveResult } from "@/lib/lockedResults";
import { claimPreview, refundPreview } from "@/lib/freePreview";
import { parseItemListing, parseSalvageListing, itemResearchPrompt, salvageResearchPrompt } from "@/lib/prompts";
import { computeDeal } from "@/lib/dealMath";

export const runtime = "nodejs";
export const maxDuration = 180; // web search + (rarely) a corrective retry can take a while

/**
 * POST /api/appraise
 * Body: { content: string | ContentBlock[], useSearch: boolean, mode: string, inputs?: object }
 *  - content: the user message for Claude (text, or blocks incl. base64 images)
 *  - useSearch: attach the web search tool
 *  - mode: "car" | "item" | "salvage" — recorded on the Appraisal row
 *  - inputs: the form fields, stored with a locked result so the page can
 *            rebuild the view after the Stripe redirect
 * Returns: { json, pro } — or, for a non-Pro research call,
 *          { locked: true, resultId, teaser, price, pro: false }
 *
 * Vehicle deal analysis: body { analysis: "vehicle", listing, images }. The
 * server builds the prompt, validates the result against a schema (one
 * corrective retry) and returns { analysis, pro } (or the locked shape).
 *
 * Item / salvage research: body { analysis: "item" | "salvage", listing } —
 * the server builds the prompt from the listing fields (lib/prompts.js), so a
 * client (the mobile app) sends fields, never prompts. The web page still
 * sends `content` for these; both paths are locked the same way.
 *
 * Full (Pro) results also carry `deal`: the offer / verdict computed by
 * lib/dealMath.js, so clients don't re-implement it.
 *
 * One free appraisal, then Pro (lib/freePreview.ts). For a research call
 * (web search, or the vehicle analysis) by a non-Pro user:
 *  - signed in, free appraisal left → it's claimed before the run (refunded
 *    if the run fails) and the full result comes back with `freePreview`;
 *  - signed in, none left → 402 `pro_required` before anything is spent;
 *  - signed out → the run happens but is stored locked: only a teaser comes
 *    back, and signing in spends the free appraisal on it
 *    (POST /api/free-preview).
 * The server decides this, not the client. Plain extraction (no search)
 * stays open and unlocked.
 */
export async function POST(req) {
  // Blanket per-IP cap on every call, since extraction is open to anonymous
  // callers. Cheap, so check it before touching the DB or Anthropic.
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
  let { content, useSearch = false, mode = "car" } = body || {};
  if (!["car", "item", "salvage"].includes(mode)) mode = "car";

  const isVehicle = body?.analysis === "vehicle";
  let vehicle = null;
  if (isVehicle) {
    vehicle = parseVehicleRequest(body);
    if (!vehicle.ok) return NextResponse.json({ error: "bad_request", detail: vehicle.error }, { status: 400 });
    useSearch = true;
    mode = "car";
  } else if (body?.analysis === "item" || body?.analysis === "salvage") {
    const parsed = body.analysis === "item" ? parseItemListing(body.listing) : parseSalvageListing(body.listing);
    if (!parsed.ok) return NextResponse.json({ error: "bad_request", detail: parsed.error }, { status: 400 });
    mode = body.analysis;
    content = mode === "item" ? itemResearchPrompt(parsed.item) : salvageResearchPrompt(parsed.sal);
    useSearch = true;
    if (!body.inputs) body.inputs = mode === "item" ? { item: parsed.item } : { sal: parsed.sal };
  } else if (!content) {
    return NextResponse.json({ error: "Missing content" }, { status: 400 });
  }
  // The stored form inputs (to rebuild a view, and for the deal math):
  // default to the parsed listing when the client didn't send its own.
  if (isVehicle && !body.inputs) body.inputs = { car: { ...vehicle.listing } };
  const research = isVehicle || !!useSearch;

  const user = await getCurrentUser();
  const pro = await isPro(user);
  const ctx = { route: "appraise", userId: user?.id, ip, pro };

  if (research) {
    if (user) {
      // Bounds spend for Pro, which otherwise has no ceiling.
      const userLimit = await rateLimit(`appraise-user:${user.id}`, { max: 20, windowMs: 60 * 60 * 1000 });
      if (!userLimit.ok) {
        return NextResponse.json(
          { error: "rate_limited", detail: `Too many appraisals. Try again in ${Math.ceil(userLimit.retryAfter / 60)} min.` },
          { status: 429, headers: { "retry-after": String(userLimit.retryAfter) } }
        );
      }
    }
    if (!pro) {
      // Signed-out runs cost a full analysis that only pays off if they sign
      // in, so bound them per IP and across everyone per day.
      if (!user) {
        const daily = await rateLimit(`locked-ip:${ip}`, { max: Number(process.env.ANON_DAILY_PER_IP) || 3, windowMs: 24 * 60 * 60 * 1000 });
        if (!daily.ok) {
          return NextResponse.json(
            { error: "rate_limited", detail: "That's today's limit without an account. Sign in to see your free appraisal, or go Pro for unlimited." },
            { status: 429 }
          );
        }
      }
      if (!(await dailyBudgetOk("locked", Number(process.env.LOCKED_DAILY_CAP) || 300))) {
        return NextResponse.json({ error: "busy", detail: "Appraisals are busy right now — try again later." }, { status: 503 });
      }
    }
  }

  // Signed in without Pro: this run is the free appraisal, or nothing.
  const freeRun = research && !pro && !!user;
  if (freeRun && !(await claimPreview(user.id))) {
    return NextResponse.json(
      { error: "pro_required", detail: "You've used your free appraisal. Go Pro for unlimited appraisals." },
      { status: 402 }
    );
  }
  const fail = async (failure) => {
    if (freeRun) await refundPreview(user.id);
    return NextResponse.json(failure.body, { status: failure.http });
  };

  let result;
  let usage = null;
  let sources = [];
  if (isVehicle) {
    const out = await runVehicleAnalysis({ listing: vehicle.listing, images: vehicle.images, ctx });
    if (!out.ok) return fail(out.failure);
    result = out.analysis;
    usage = out.usage;
    sources = result?.meta?.sources_found || [];
  } else {
    const messages = [{ role: "user", content: fromAnthropicContent(content) || "" }];
    const out = await completeJson({
      task: useSearch ? "research" : "extract",
      messages,
      search: useSearch ? { maxUses: 6 } : undefined,
      maxTokens: useSearch ? 3000 : 1500,
      schema: !useSearch ? extractFields : mode === "item" ? itemResearch : mode === "salvage" ? salvageResearch : anyObject,
      invalid: { http: 502, body: { error: "Could not parse AI response" } },
      ctx,
    });
    if (!out.ok) return fail(out.failure);
    result = out.value;
    const c = out.completion;
    usage = { provider: c.provider, model: c.model, tokensIn: c.tokensIn, tokensOut: c.tokensOut, costMicros: c.costMicros };
    sources = c.sources;
  }

  // Usage history for signed-in accounts; a failure here shouldn't fail the run.
  if (research && user) {
    await prisma.appraisal.create({ data: { userId: user.id, mode } }).catch((e) => console.error("appraisal row:", e));
  }

  // Every signed-in research run becomes a Deal (+ a versioned Analysis) in
  // Postgres; `dealId` in the body re-analyzes an existing deal. Fails soft.
  const saveDeal = async ({ resultId, locked, teaser, deal }) => {
    if (!research || !user) return null;
    const dealId = await recordAppraisal({
      userId: user.id, mode, result, teaser, inputs: body.inputs, deal, resultId, locked, usage, sources,
      sourceType: typeof body.sourceType === "string" ? body.sourceType.slice(0, 20) : "appraisal",
      dealId: typeof body.dealId === "string" ? body.dealId : null,
    });
    if (dealId && isVehicle && vehicle.images?.length) await storePhotos(user.id, dealId, vehicle.images);
    return dealId;
  };

  if (research && !pro && !user) {
    const { id, teaser } = await saveResult({ mode, result, inputs: body.inputs, userId: null });
    return NextResponse.json({ locked: true, resultId: id, mode, teaser, signIn: true, pro: false });
  }
  // Pro and free-appraisal results are stored already paid, so they get an
  // id for the negotiation coach, share cards and the saved-deals list. A
  // storage hiccup shouldn't cost anyone their result.
  let resultId = null;
  if (research) {
    resultId = await saveResult({ mode, result, inputs: body.inputs, userId: user?.id, paid: true, via: pro ? "pro" : "free" })
      .then((r) => r.id)
      .catch((e) => { console.error("save result:", e); return null; });
  }
  const deal = research ? computeDeal(mode, result, body.inputs || {}) : undefined;
  const dealId = await saveDeal({ resultId, locked: false, deal });
  const extra = freeRun ? { freePreview: true } : {};
  if (isVehicle) return NextResponse.json({ analysis: result, pro, resultId, dealId, deal, ...extra });
  return NextResponse.json({ json: result, pro, resultId, dealId, deal, ...extra });
}
