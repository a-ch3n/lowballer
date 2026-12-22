import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isPro } from "@/lib/entitlements";
import { enrichDeal } from "@/lib/os/facts";
import { runRisk } from "@/lib/os/risk";
import { clientKey, rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const maxDuration = 60;

/** POST /api/deals/:id/risk → the risk & scam check. Saved as a versioned
 *  Analysis (kind "risk"); the summary goes on Deal.facts.risk. */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "auth" }, { status: 401 });
  const lim = await rateLimit(`risk-user:${user.id}`, { max: 30, windowMs: 60 * 60 * 1000 });
  if (!lim.ok) return NextResponse.json({ error: "rate_limited", detail: "Too many checks — try again in a bit." }, { status: 429 });

  const deal = await prisma.deal.findFirst({
    where: { id: params.id, userId: user.id },
    include: { analyses: { where: { kind: "appraisal" }, orderBy: { version: "desc" }, take: 1 } },
  });
  if (!deal) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const facts: any = (await enrichDeal(user.id, deal.id)) || {};
  const a = deal.analyses[0];
  const out: any = a && !a.locked ? a.output : null;
  const mid = deal.vertical === "car" ? out?.market_value?.mid : deal.vertical === "salvage" ? out?.rebuilt_resale : out?.ebay_sold_mid;
  const risk = await runRisk({
    deal: { id: deal.id, userId: user.id, vertical: deal.vertical, askingCents: deal.askingCents, raw: deal.raw, vin: deal.vin },
    marketMidCents: Number(mid) > 0 ? Math.round(Number(mid) * 100) : null,
    vin: facts.vin || null,
    recalls: facts.recalls || null,
    ai: true,
    ctx: { route: "risk", userId: user.id, ip: clientKey(req), pro: await isPro(user) },
  });

  const last = await prisma.analysis.findFirst({ where: { dealId: deal.id }, orderBy: { version: "desc" }, select: { version: true } });
  await prisma.$transaction([
    prisma.analysis.create({
      data: { dealId: deal.id, version: (last?.version || 0) + 1, kind: "risk", output: risk as any, confidence: null, sources: risk.signals.map((s) => s.source) as any },
    }),
    prisma.deal.update({ where: { id: deal.id }, data: { facts: { ...facts, risk: { score: risk.score, level: risk.level, at: risk.at } } } }),
    prisma.dealEvent.create({ data: { dealId: deal.id, actor: "user", type: "risk_checked", payload: { score: risk.score, level: risk.level, signals: risk.signals.length } } }),
  ]);
  return NextResponse.json({ risk });
}
