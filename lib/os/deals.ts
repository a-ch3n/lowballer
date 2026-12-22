import { prisma } from "@/lib/db";
import { computeDeal } from "@/lib/dealMath";
import { getResult } from "@/lib/lockedResults";

import { canTransition, isState, nextStates, type DealState } from "./states";

/* Deals in Postgres. Phase 1 mirrors every signed-in appraisal into a Deal
   + versioned Analysis while results keep living in Redis (lb_result), so
   unlocks, share cards and the mobile app are unchanged (§8 of
   ARCHITECTURE-OS.md). Everything here fails soft: a DB error is logged and
   never fails the appraisal itself. */

type Mode = "car" | "item" | "salvage";
const VERTICAL: Record<Mode, string> = { car: "car", item: "goods", salvage: "salvage" };

const join = (...a: unknown[]) => a.filter((x) => x != null && String(x).trim()).join(" ").trim();
const cents = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
};

/** A valid-looking VIN from the form inputs, normalized, or null. */
export function vinOf(inputs: any): string | null {
  const v = String(inputs?.car?.vin ?? inputs?.sal?.vin ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return v.length === 17 && !/[IOQ]/.test(v) ? v : null;
}

/** Title, asking price and location from the stored form inputs. */
export function describe(mode: Mode, inputs: any) {
  const i = inputs || {};
  if (mode === "car") {
    const c = i.car || {};
    return { title: join(c.year, c.make, c.model, c.trim) || "Vehicle", askingCents: cents(c.asking ?? c.price), locationText: c.location || null, sourceUrl: c.url || null };
  }
  if (mode === "salvage") {
    const s = i.sal || {};
    return { title: join(s.year, s.make, s.model) || "Salvage lot", askingCents: cents(s.bid), locationText: s.location || null, sourceUrl: s.url || null };
  }
  const it = i.item || {};
  return { title: join(it.brand, it.name) || "Item", askingCents: cents(it.asking ?? it.price), locationText: it.location || null, sourceUrl: it.url || null };
}

const dollars = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) : null);

/** The board's score for a deal, from the analysis + lib/dealMath output. */
function scoreOf(mode: Mode, result: any, deal: any) {
  return {
    dealScore: typeof result?.deal_score === "number" ? result.deal_score : null,
    verdict: deal?.verdict?.key ?? null, // good | fair | bad
    verdictLabel: deal?.verdict?.label ?? null,
    targetCents: dollars(deal?.offer?.target),
    walkCents: dollars(deal?.offer?.walk),
    maxBidCents: dollars(deal?.salCalc?.maxBid),
    profitCents: dollars(deal?.flipCalc?.profitAtAsking ?? deal?.salCalc?.profit),
    roi: deal?.flipCalc?.roiAtAsking ?? deal?.salCalc?.roi ?? null,
  };
}

/** Records one appraisal as a Deal (new) + Analysis v1, or as the next
 *  Analysis version when `dealId` names an existing deal of this user. */
export async function recordAppraisal(args: {
  userId: string;
  mode: Mode;
  result: unknown;
  teaser?: unknown;
  inputs: unknown;
  deal?: unknown;
  resultId: string | null;
  locked: boolean;
  usage?: { provider?: string; model?: string; tokensIn?: number; tokensOut?: number; costMicros?: number } | null;
  sources?: { title: string; url: string }[];
  sourceType?: string;
  dealId?: string | null;
}): Promise<string | null> {
  try {
    const d = describe(args.mode, args.inputs);
    const score = scoreOf(args.mode, args.result, args.deal);
    const fetchedAt = new Date().toISOString();
    const analysis = {
      kind: "appraisal",
      provider: args.usage?.provider ?? null,
      model: args.usage?.model ?? null,
      output: (args.result ?? {}) as any,
      teaser: (args.teaser ?? null) as any,
      offer: (args.deal ?? null) as any,
      sources: (args.sources || []).map((s) => ({ ...s, fetchedAt })) as any,
      tokensIn: args.usage?.tokensIn || 0,
      tokensOut: args.usage?.tokensOut || 0,
      costMicros: args.usage?.costMicros || 0,
      locked: args.locked,
      unlockedAt: args.locked ? null : new Date(),
      legacyResultId: args.resultId,
    };

    if (args.dealId) {
      const existing = await prisma.deal.findFirst({ where: { id: args.dealId, userId: args.userId }, select: { id: true } });
      if (existing) {
        const last = await prisma.analysis.findFirst({ where: { dealId: existing.id }, orderBy: { version: "desc" }, select: { version: true } });
        await prisma.$transaction([
          prisma.analysis.create({ data: { ...analysis, dealId: existing.id, version: (last?.version || 0) + 1 } }),
          prisma.deal.update({ where: { id: existing.id }, data: { score, ...(d.askingCents ? { askingCents: d.askingCents } : {}) } }),
          prisma.dealEvent.create({ data: { dealId: existing.id, actor: "user", type: "analyzed", payload: { version: (last?.version || 0) + 1, resultId: args.resultId } } }),
        ]);
        return existing.id;
      }
    }

    const deal = await prisma.deal.create({
      data: {
        userId: args.userId,
        vertical: VERTICAL[args.mode],
        state: "analyzed",
        title: d.title.slice(0, 200),
        sourceType: args.sourceType || "appraisal",
        sourceUrl: d.sourceUrl,
        askingCents: d.askingCents,
        locationText: d.locationText,
        vin: vinOf(args.inputs),
        raw: (args.inputs ?? null) as any,
        score,
        analyses: { create: { ...analysis, version: 1 } },
        events: { create: { actor: "user", type: "created", payload: { from: "appraisal", resultId: args.resultId } } },
      },
      select: { id: true },
    });
    return deal.id;
  } catch (e) {
    console.error("recordAppraisal:", e);
    return null;
  }
}

/** Called when a Redis result is marked paid: unlock its Analysis too and
 *  fill in the deal's offer numbers, now that they may be shown. */
export async function recordUnlock(resultId: string, rec?: any) {
  try {
    const a = await prisma.analysis.findUnique({ where: { legacyResultId: resultId }, select: { id: true, dealId: true, unlockedAt: true } });
    if (!a || a.unlockedAt) return;
    const deal = rec?.result ? computeDeal(rec.mode, rec.result, rec.inputs || {}) : null;
    await prisma.$transaction([
      prisma.analysis.update({ where: { id: a.id }, data: { locked: false, unlockedAt: new Date(), ...(deal ? { offer: deal as any } : {}) } }),
      ...(deal ? [prisma.deal.update({ where: { id: a.dealId }, data: { score: scoreOf(rec.mode, rec.result, deal) } })] : []),
      prisma.dealEvent.create({ data: { dealId: a.dealId, actor: "system", type: "unlocked", payload: { resultId } } }),
    ]);
  } catch (e) {
    console.error("recordUnlock:", e);
  }
}

/** Claims results this device already holds (its "My deals" ids) into the
 *  account. Holding an unguessable result id is the proof; a result that
 *  belongs to a different account is refused. Already-claimed ids are skipped. */
export async function claimResults(userId: string, ids: string[]) {
  let claimed = 0;
  for (const id of ids.slice(0, 50)) {
    const rec: any = await getResult(id);
    if (!rec) continue;
    if (rec.userId && rec.userId !== userId) continue;
    const exists = await prisma.analysis.findUnique({ where: { legacyResultId: id }, select: { id: true } }).catch(() => null);
    if (exists) continue;
    const dealId = await recordAppraisal({
      userId,
      mode: rec.mode,
      result: rec.result,
      teaser: rec.teaser,
      inputs: rec.inputs,
      deal: rec.paid ? computeDeal(rec.mode, rec.result, rec.inputs || {}) : undefined,
      resultId: id,
      locked: !rec.paid,
      sourceType: "claim",
    });
    if (dealId) {
      claimed++;
      await prisma.dealEvent.create({ data: { dealId, actor: "user", type: "claimed", payload: { resultId: id } } }).catch(() => {});
    }
  }
  return claimed;
}

/** A transition requested by `actor`, validated against the state machine. */
export async function transitionDeal(userId: string, dealId: string, to: unknown, actor: "user" | `agent:${string}` = "user") {
  if (!isState(to)) return { ok: false as const, http: 400, error: "unknown state" };
  const deal = await prisma.deal.findFirst({ where: { id: dealId, userId }, select: { id: true, state: true } });
  if (!deal) return { ok: false as const, http: 404, error: "not found" };
  const from = deal.state as DealState;
  const check = canTransition(from, to, actor);
  if (!check.ok) return { ok: false as const, http: 409, error: check.reason };
  await prisma.$transaction([
    prisma.deal.update({ where: { id: deal.id }, data: { state: to } }),
    prisma.dealEvent.create({ data: { dealId: deal.id, actor, type: "transition", payload: { from, to } } }),
  ]);
  return { ok: true as const, from, to };
}

/** The board's view of a deal. Locked analyses expose only their teaser. */
export function dealSummary(d: any) {
  const latest = d.analyses?.[0];
  return {
    id: d.id,
    vertical: d.vertical,
    state: d.state,
    next: isState(d.state) ? nextStates(d.state) : [],
    title: d.title,
    sourceType: d.sourceType,
    sourceUrl: d.sourceUrl,
    askingCents: d.askingCents,
    locationText: d.locationText,
    vin: d.vin ?? null,
    distance: d.facts?.distance ? { miles: d.facts.distance.miles, minutes: d.facts.distance.minutes } : null,
    // The risk check never uses a locked analysis's numbers, so it always shows.
    risk: d.facts?.risk ? { score: d.facts.risk.score, level: d.facts.risk.level } : null,
    // A locked analysis shows only what its teaser would (score / car verdict),
    // never the offer numbers.
    score: latest && !latest.locked ? d.score : { dealScore: d.score?.dealScore ?? null, verdict: null },
    resultId: latest?.legacyResultId ?? null,
    locked: latest ? latest.locked : null,
    analyses: d._count?.analyses ?? undefined,
    archivedAt: d.archivedAt,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}

/** Creates Watching deals from intake (email, CSV, share). Skips URLs the
 *  user already tracks. Returns the new deal ids. */
export async function createWatchingDeals(
  userId: string,
  items: { title: string; url?: string | null; askingCents?: number | null; vertical?: string; locationText?: string | null; vin?: string | null }[],
  sourceType: "email" | "csv" | "share",
  meta: Record<string, unknown> = {}
): Promise<string[]> {
  const urls = items.map((i) => i.url).filter(Boolean) as string[];
  const existing = urls.length
    ? new Set((await prisma.deal.findMany({ where: { userId, sourceUrl: { in: urls } }, select: { sourceUrl: true } })).map((d) => d.sourceUrl))
    : new Set<string | null>();
  const ids: string[] = [];
  for (const it of items) {
    if (it.url && existing.has(it.url)) continue;
    const d = await prisma.deal.create({
      data: {
        userId,
        vertical: ["car", "salvage", "goods", "realestate"].includes(String(it.vertical)) ? String(it.vertical) : "goods",
        state: "watching",
        title: (it.title || "Untitled listing").slice(0, 200),
        sourceType,
        sourceUrl: it.url || null,
        askingCents: it.askingCents && it.askingCents > 0 && it.askingCents < 1e11 ? Math.round(it.askingCents) : null,
        locationText: it.locationText ? it.locationText.slice(0, 120) : null,
        vin: it.vin || null,
        events: { create: { actor: "system", type: "created", payload: { from: sourceType, ...meta } as any } },
      },
      select: { id: true },
    });
    if (it.url) existing.add(it.url);
    ids.push(d.id);
  }
  return ids;
}
