import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { dealSummary, transitionDeal } from "@/lib/os/deals";
import { LEDGER_KINDS, listedEstimate, onTransition, totals } from "@/lib/os/books";
import { cleanFlipInput, computeFlip, defaultFlip } from "@/lib/os/flip";
import { nextStates, type DealState } from "@/lib/os/states";
import { feeTable, isChannel } from "@/lib/sources/fees";
import { checkVin } from "@/lib/sources/nhtsa";

export const runtime = "nodejs";

async function load(userId: string, id: string) {
  return prisma.deal.findFirst({
    where: { id, userId },
    include: {
      analyses: {
        orderBy: { version: "desc" },
        select: { id: true, version: true, kind: true, provider: true, model: true, locked: true, legacyResultId: true, sources: true, output: true, offer: true, createdAt: true },
      },
      events: { orderBy: { createdAt: "desc" }, take: 100, select: { actor: true, type: true, payload: true, createdAt: true } },
      photos: { select: { id: true, kind: true, createdAt: true } },
      ledger: { orderBy: { occurredAt: "asc" }, select: { id: true, kind: true, amountCents: true, note: true, occurredAt: true } },
      _count: { select: { analyses: true } },
    },
  });
}

/** GET /api/deals/:id → everything the deal page shows. A locked appraisal
 *  exposes nothing beyond its teaser-level fields. */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "auth" }, { status: 401 });
  const d = await load(user.id, params.id);
  if (!d) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const appraisal = d.analyses.find((a) => a.kind === "appraisal");
  const risk = d.analyses.find((a) => a.kind === "risk");
  const unlocked = appraisal && !appraisal.locked ? appraisal : null;
  const flipInput = cleanFlipInput(d.flip) || defaultFlip(d.vertical, d.score, d.askingCents, unlocked?.offer, unlocked?.output);

  return NextResponse.json({
    deal: { ...dealSummary({ ...d, analyses: appraisal ? [appraisal] : [] }), raw: d.raw },
    appraisal: appraisal
      ? { version: appraisal.version, locked: appraisal.locked, resultId: appraisal.legacyResultId, provider: appraisal.provider, model: appraisal.model, createdAt: appraisal.createdAt, sources: unlocked ? appraisal.sources : null }
      : null,
    risk: risk ? { version: risk.version, ...(risk.output as any) } : null,
    facts: d.facts || {},
    flip: { input: flipInput, saved: !!d.flip, result: computeFlip(flipInput) },
    money: (() => {
      const t = totals(d.ledger);
      return {
        entries: d.ledger,
        totals: t,
        kinds: Object.entries(LEDGER_KINDS).map(([id, k]) => ({ id, label: k.label, group: k.group })),
        listing: { listPriceCents: d.listPriceCents, listedOn: d.listedOn, listedAt: d.listedAt, estimate: listedEstimate(d.listPriceCents, d.listedOn, t.costBasis) },
        acquiredAt: d.acquiredAt,
        soldAt: d.soldAt,
      };
    })(),
    recon: Array.isArray(d.recon) ? d.recon : [],
    fees: feeTable(),
    analyses: d.analyses.map((a) => ({ version: a.version, kind: a.kind, locked: a.locked, createdAt: a.createdAt })),
    events: d.events,
    photos: d.photos,
    next: nextStates(d.state as DealState),
  });
}

/** PATCH /api/deals/:id
 *  { state } — validated by the state machine. Moving to acquired / listed /
 *    sold can carry { amountCents } (purchase or sale price), { listPriceCents,
 *    channel } and { feesCents } — recorded on the deal and in its ledger.
 *  { listPriceCents } | { listedOn } | { sourceUrl } | { recon: [{ id, text, done }] }
 *  { archived } | { title } | { vin } | { locationText } | { askingCents }
 *  { flip } — saves calculator inputs; returns the computed result */
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "auth" }, { status: 401 });
  const b = (await req.json().catch(() => null)) as any;
  if (b?.state) {
    const r = await transitionDeal(user.id, params.id, b.state, "user");
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.http });
    await onTransition(user.id, params.id, r.to, b).catch((e) => console.error("transition money:", e));
    return NextResponse.json({ ok: true, from: r.from, to: r.to, next: nextStates(r.to) });
  }
  const own = await prisma.deal.findFirst({ where: { id: params.id, userId: user.id }, select: { id: true } });
  if (!own) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const data: Record<string, unknown> = {};
  if (typeof b?.archived === "boolean") data.archivedAt = b.archived ? new Date() : null;
  if (typeof b?.title === "string" && b.title.trim()) data.title = b.title.trim().slice(0, 200);
  if (b?.vin !== undefined) {
    if (b.vin === null || b.vin === "") data.vin = null;
    else {
      const c = checkVin(b.vin);
      if (!c.ok) return NextResponse.json({ error: "bad_vin", detail: c.error }, { status: 400 });
      data.vin = c.vin;
    }
  }
  if (typeof b?.locationText === "string") {
    data.locationText = b.locationText.trim().slice(0, 120) || null;
    data.lat = null; // re-geocoded on the next enrich
    data.lng = null;
  }
  if (b?.askingCents !== undefined) {
    const a = Number(b.askingCents);
    data.askingCents = Number.isInteger(a) && a > 0 && a < 1e11 ? a : null;
  }
  if (b?.sourceUrl !== undefined) {
    if (!b.sourceUrl) data.sourceUrl = null;
    else {
      try {
        const u = new URL(String(b.sourceUrl).trim());
        if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error();
        data.sourceUrl = u.toString().slice(0, 1000);
      } catch {
        return NextResponse.json({ error: "bad_url", detail: "That doesn't look like a link." }, { status: 400 });
      }
    }
  }
  if (b?.listPriceCents !== undefined) {
    const n = Number(b.listPriceCents);
    data.listPriceCents = Number.isInteger(n) && n > 0 && n < 1e11 ? n : null;
  }
  if (b?.listedOn !== undefined) data.listedOn = isChannel(b.listedOn) ? b.listedOn : null;
  if (Array.isArray(b?.recon)) {
    data.recon = b.recon
      .slice(0, 50)
      .map((r: any, i: number) => ({ id: String(r?.id || i).slice(0, 40), text: String(r?.text || "").trim().slice(0, 200), done: !!r?.done }))
      .filter((r: any) => r.text);
  }
  let flipResult = null;
  if (b?.flip !== undefined) {
    const f = b.flip === null ? null : cleanFlipInput(b.flip);
    data.flip = f ? (f as any) : Prisma.DbNull;
    if (f) flipResult = computeFlip(f);
  }
  if (!Object.keys(data).length) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  await prisma.$transaction([
    prisma.deal.update({ where: { id: own.id }, data }),
    prisma.dealEvent.create({ data: { dealId: own.id, actor: "user", type: "edited", payload: Object.keys(data) } }),
  ]);
  return NextResponse.json({ ok: true, ...(flipResult ? { flip: flipResult } : {}) });
}
