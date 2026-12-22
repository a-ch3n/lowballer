import crypto from "crypto";

import { prisma } from "@/lib/db";

import type { Failure, ProviderId, UsageCtx } from "./types";

/* Cost tracking and budgets. Every AI call is logged to UsageEvent with an
   estimated cost; before a call, the user's monthly budget and the global
   monthly budget are checked. Prices are list prices (USD per 1M tokens /
   per 1,000 searches) — estimates for budgeting, not invoices. */

const PRICE_PER_M: Record<string, [number, number]> = {
  "claude-sonnet-4-6": [3, 15],
  "qwen4-max": [1.5, 4.5],
  "qwen3.8-max": [2, 6],
  "qwen3.7-plus": [0.4, 1.6],
  "qwen3.8-flash": [0.15, 0.47],
  "qwen-flash": [0.05, 0.4],
  "qwen-plus": [0.4, 1.2],
  "qwen3-vl-plus": [0.2, 1.6],
};
const DEFAULT_PRICE: [number, number] = [3, 15]; // unknown model: assume a Sonnet-class price
const SEARCH_PER_1K: Record<string, number> = { native: 10, tavily: 8, brave: 5, serper: 1 };

export function estimateCostMicros(model: string, tokensIn: number, tokensOut: number, searches: number, searchProvider: string): number {
  const [pin, pout] = PRICE_PER_M[model] || DEFAULT_PRICE;
  const usd = (tokensIn * pin + tokensOut * pout) / 1_000_000 + (searches * (SEARCH_PER_1K[searchProvider] ?? 10)) / 1000;
  return Math.round(usd * 1_000_000);
}

const ipHash = (ip?: string | null) =>
  ip ? crypto.createHash("sha256").update(`${ip}|${process.env.APP_SECRET || ""}`).digest("hex").slice(0, 32) : null;

const monthStart = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
};

const usd = (v: string | undefined, fallback: number | null) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/** A Failure if this call would go over budget, else null. Fails open on a
 *  database error — the per-IP / per-user rate limits still apply. */
export async function checkBudget(ctx: UsageCtx): Promise<Failure | null> {
  try {
    const since = monthStart();
    const globalCap = usd(process.env.AI_BUDGET_MONTHLY_USD, null);
    if (globalCap) {
      const g = await prisma.usageEvent.aggregate({ _sum: { costMicros: true }, where: { createdAt: { gte: since } } });
      if ((g._sum.costMicros || 0) >= globalCap * 1_000_000) {
        return { http: 503, body: { error: "ai_budget", detail: "Lowballer has hit its AI budget for the month. Try again later." } };
      }
    }
    if (ctx.userId) {
      // Non-Pro runs are already bounded by the locked-run caps and paid per
      // result, so they have no per-user AI budget unless one is set.
      const cap = ctx.pro ? usd(process.env.AI_BUDGET_USER_PRO_USD, 30) : usd(process.env.AI_BUDGET_USER_FREE_USD, null);
      const u = await prisma.usageEvent.aggregate({ _sum: { costMicros: true }, where: { userId: ctx.userId, createdAt: { gte: since } } });
      if (cap && (u._sum.costMicros || 0) >= cap * 1_000_000) {
        return {
          http: 429,
          body: { error: "user_budget", detail: "You've reached this month's AI usage limit on your plan. It resets on the 1st." },
        };
      }
    }
  } catch (e) {
    console.error("budget check:", e);
  }
  return null;
}

export async function recordUsage(
  ctx: UsageCtx,
  u: { task: string; provider: ProviderId; model: string; tokensIn: number; tokensOut: number; searches: number; searchProvider: string }
): Promise<number> {
  const costMicros = estimateCostMicros(u.model, u.tokensIn, u.tokensOut, u.searches, u.searchProvider);
  try {
    await prisma.usageEvent.create({
      data: {
        userId: ctx.userId || null,
        ipHash: ipHash(ctx.ip),
        route: ctx.route,
        task: u.task,
        provider: u.provider,
        model: u.model,
        tokensIn: u.tokensIn,
        tokensOut: u.tokensOut,
        searches: u.searches,
        costMicros,
      },
    });
  } catch (e) {
    console.error("usage log:", e);
  }
  return costMicros;
}
