/* Finder deal math — pure functions, no I/O, unit-tested in math.test.ts.
   Money is integer cents. Nothing here invents a value: with no comps the
   resale value is null and the deal "needs pricing".

   profit   = resale − purchase − selling fees − shipping − travel − repairs
   ROI      = profit / (purchase + shipping + travel + repairs)
   max offer = the highest whole-dollar purchase price that meets BOTH the
               minimum profit and the minimum ROI (and your max buy price)
   opening  = openingPct × max offer, never above asking

   This is separate from lib/dealMath.js (the appraiser's offer rules). */

import type { FinderSettings } from "./settings";

export type CompSource = "manual" | "ebay_active";
export type Comp = { id: string; priceCents: number; source: CompSource; title?: string; url?: string; note?: string; addedAt?: string };
export type DealCosts = { shippingCents?: number | null; travelCents?: number | null; repairsCents?: number | null };
export type Confidence = "high" | "medium" | "low";
export type Label = "great" | "lowball" | "pass" | "needs_pricing" | "no_asking";

export const LABEL_TEXT: Record<Label, string> = {
  great: "Great deal",
  lowball: "Lowball opportunity",
  pass: "Pass",
  needs_pricing: "Needs pricing",
  no_asking: "Needs asking price",
};

const isCents = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;
const floorDollar = (c: number) => Math.floor(c / 100) * 100;

export function median(xs: number[]): number | null {
  const s = xs.filter(isCents).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

function quantile(sorted: number[], q: number) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export type Resale = {
  valueCents: number | null;
  count: number;
  manualCount: number;
  activeCount: number;
  lowCents: number | null;
  highCents: number | null;
  confidence: Confidence | null;
};

/** Comp price as used: eBay active asking prices are discounted (they're
 *  what sellers ask, not what buyers paid). Hand-entered comps are taken as
 *  real sale prices. */
export const usedPrice = (c: Comp, activeDiscount: number) =>
  c.source === "ebay_active" ? Math.round(c.priceCents * (1 - activeDiscount)) : c.priceCents;

/**
 * Resale value = median of the comps. Confidence:
 *  - high: 5+ sale prices you entered, tightly grouped (IQR ≤ 40% of median)
 *  - medium: 3+ sale prices you entered, or 5+ comps counting eBay asking prices
 *  - low: anything less (1–2 comps, or a few asking prices)
 */
export function resaleValue(comps: Comp[] | null | undefined, activeDiscount: number): Resale {
  const valid = (comps || []).filter((c) => c && isCents(c.priceCents) && c.priceCents > 0);
  const prices = valid.map((c) => usedPrice(c, activeDiscount)).sort((a, b) => a - b);
  const manualCount = valid.filter((c) => c.source === "manual").length;
  const activeCount = valid.length - manualCount;
  if (!prices.length) return { valueCents: null, count: 0, manualCount: 0, activeCount: 0, lowCents: null, highCents: null, confidence: null };
  const value = median(prices) as number;
  const iqr = prices.length >= 4 ? quantile(prices, 0.75) - quantile(prices, 0.25) : Infinity;
  const tight = value > 0 && iqr / value <= 0.4;
  const confidence: Confidence = manualCount >= 5 && tight ? "high" : manualCount >= 3 || prices.length >= 5 ? "medium" : "low";
  return { valueCents: value, count: prices.length, manualCount, activeCount, lowCents: prices[0], highCents: prices[prices.length - 1], confidence };
}

export function sellingFeeCents(resaleCents: number, s: Pick<FinderSettings, "feePct" | "feeFixedCents">): number {
  if (!isCents(resaleCents) || resaleCents === 0) return 0;
  return Math.round(resaleCents * s.feePct) + s.feeFixedCents;
}

/** Shipping + travel + repairs for this deal: its own figures, else your defaults. */
export function otherCosts(costs: DealCosts | null | undefined, s: Pick<FinderSettings, "shippingCents" | "travelCents" | "repairsCents">) {
  const pick = (v: number | null | undefined, d: number) => (isCents(v) ? v : d);
  const shipping = pick(costs?.shippingCents, s.shippingCents);
  const travel = pick(costs?.travelCents, s.travelCents);
  const repairs = pick(costs?.repairsCents, s.repairsCents);
  return { shipping, travel, repairs, total: shipping + travel + repairs };
}

export function profitAt(priceCents: number, resaleCents: number, costs: DealCosts | null | undefined, s: FinderSettings): number {
  return resaleCents - priceCents - sellingFeeCents(resaleCents, s) - otherCosts(costs, s).total;
}

/** Null when nothing was spent (no cash cost to divide by). */
export function roiAt(priceCents: number, resaleCents: number, costs: DealCosts | null | undefined, s: FinderSettings): number | null {
  const cash = priceCents + otherCosts(costs, s).total;
  return cash > 0 ? profitAt(priceCents, resaleCents, costs, s) / cash : null;
}

/** Both minimums met at this price (and within your max buy price). With
 *  zero cash cost, ROI is unbounded, so any profit ≥ the minimum counts. */
export function meetsAt(priceCents: number, resaleCents: number, costs: DealCosts | null | undefined, s: FinderSettings): boolean {
  if (s.maxBuyCents != null && priceCents > s.maxBuyCents) return false;
  const profit = profitAt(priceCents, resaleCents, costs, s);
  if (profit < s.minProfitCents) return false;
  const roi = roiAt(priceCents, resaleCents, costs, s);
  return roi === null ? profit > 0 || s.minProfitCents <= 0 : roi >= s.minRoi;
}

/** Highest whole-dollar price meeting both minimums; null when even $0 doesn't. */
export function maxOffer(resaleCents: number | null, costs: DealCosts | null | undefined, s: FinderSettings): number | null {
  if (!isCents(resaleCents)) return null;
  const other = otherCosts(costs, s).total;
  const net = resaleCents - sellingFeeCents(resaleCents, s) - other; // profit before the purchase price
  const byProfit = net - s.minProfitCents;
  const byRoi = (net - s.minRoi * other) / (1 + s.minRoi);
  let max = Math.min(byProfit, byRoi);
  if (s.maxBuyCents != null) max = Math.min(max, s.maxBuyCents);
  if (!Number.isFinite(max) || max < 0) return meetsAt(0, resaleCents, costs, s) ? 0 : null;
  let p = floorDollar(Math.floor(max));
  // Guard against rounding at the edge.
  while (p > 0 && !meetsAt(p, resaleCents, costs, s)) p -= 100;
  return meetsAt(p, resaleCents, costs, s) ? p : null;
}

export function openingOffer(maxCents: number | null, askingCents: number | null | undefined, s: Pick<FinderSettings, "openingPct">): number | null {
  if (maxCents == null) return null;
  const open = floorDollar(Math.floor(maxCents * s.openingPct));
  return isCents(askingCents) ? Math.min(open, askingCents) : open;
}

export type Evaluation = {
  resale: Resale;
  feeCents: number | null;
  costs: { shipping: number; travel: number; repairs: number; total: number };
  profitAtAskingCents: number | null;
  roiAtAsking: number | null;
  maxOfferCents: number | null;
  openingOfferCents: number | null;
  label: Label;
  /** The price the headline profit/ROI are shown at: asking for a great
   *  deal, your max offer for a lowball, else asking. */
  headline: { at: "asking" | "max_offer"; priceCents: number | null; profitCents: number | null; roi: number | null };
};

export function evaluate(
  d: { askingCents: number | null | undefined; comps: Comp[] | null | undefined; costs?: DealCosts | null },
  s: FinderSettings
): Evaluation {
  const resale = resaleValue(d.comps, s.activeDiscount);
  const costs = otherCosts(d.costs, s);
  const asking = isCents(d.askingCents) ? d.askingCents : null;
  const R = resale.valueCents;
  const none = { at: "asking" as const, priceCents: asking, profitCents: null, roi: null };
  if (R === null) {
    return { resale, feeCents: null, costs, profitAtAskingCents: null, roiAtAsking: null, maxOfferCents: null, openingOfferCents: null, label: "needs_pricing", headline: none };
  }
  const max = maxOffer(R, d.costs, s);
  const open = openingOffer(max, asking, s);
  const fee = sellingFeeCents(R, s);
  if (asking === null) {
    return { resale, feeCents: fee, costs, profitAtAskingCents: null, roiAtAsking: null, maxOfferCents: max, openingOfferCents: open, label: "no_asking", headline: none };
  }
  const profitAtAsking = profitAt(asking, R, d.costs, s);
  const roiAtAsking = roiAt(asking, R, d.costs, s);
  let label: Label = "pass";
  if (meetsAt(asking, R, d.costs, s)) label = "great";
  else if (max !== null && asking > 0 && max >= s.lowballFloor * asking) label = "lowball";
  const headline =
    label === "lowball" && max !== null
      ? { at: "max_offer" as const, priceCents: max, profitCents: profitAt(max, R, d.costs, s), roi: roiAt(max, R, d.costs, s) }
      : { at: "asking" as const, priceCents: asking, profitCents: profitAtAsking, roi: roiAtAsking };
  return { resale, feeCents: fee, costs, profitAtAskingCents: profitAtAsking, roiAtAsking, maxOfferCents: max, openingOfferCents: open, label, headline };
}
