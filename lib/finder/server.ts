/* The Finder's server side: settings, pasted listings (as Deals), comps,
   statuses, saved searches and sample data. Pure math lives in math.ts;
   this file only reads, validates and writes. Nothing here fetches a
   listing page or contacts a seller. */

import { prisma } from "@/lib/db";
import { onTransition, overview, totals } from "@/lib/os/books";
import { transitionDeal } from "@/lib/os/deals";
import { isState, type DealState } from "@/lib/os/states";
import { ebayActive, ebayEnabled } from "@/lib/sources/ebay";
import { isChannel } from "@/lib/sources/fees";

import { evaluate, median, profitAt, sellingFeeCents, type Comp, type DealCosts } from "./math";
import { canonicalListingUrl } from "./parse";
import { cleanSettings, isCategory, type FinderSettings } from "./settings";
import { isStatus, OPEN_STATUSES, pathTo, statusOf, STATUS_LABEL, TARGET_STATE } from "./status";
import { warnings } from "./warnings";

export const FINDER_SOURCES = ["finder_paste", "finder_sample"];
const MAX_COMPS = 40;

type Fail = { ok: false; http: number; error: string; detail?: string; [k: string]: unknown };
const fail = (http: number, error: string, detail?: string, extra: Record<string, unknown> = {}): Fail => ({ ok: false, http, error, detail, ...extra });

const centsOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 && n < 1e10 ? n : null;
};
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function getSettings(userId: string): Promise<FinderSettings> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { finder: true } });
  return cleanSettings(u?.finder);
}

export async function saveSettings(userId: string, input: unknown): Promise<FinderSettings> {
  const s = cleanSettings(input);
  await prisma.user.update({ where: { id: userId }, data: { finder: s as any } });
  return s;
}

export function cleanComps(v: unknown): Comp[] {
  if (!Array.isArray(v)) return [];
  return v
    .slice(0, MAX_COMPS)
    .map((c: any, i): Comp | null => {
      const price = centsOrNull(c?.priceCents);
      if (!price) return null;
      const url = typeof c?.url === "string" && /^https:\/\//.test(c.url) ? c.url.slice(0, 500) : undefined;
      return {
        id: text(c?.id, 40) || `c${Date.now().toString(36)}${i}`,
        priceCents: price,
        source: c?.source === "ebay_active" ? "ebay_active" : "manual",
        title: text(c?.title, 140) || undefined,
        note: text(c?.note, 140) || undefined,
        url,
        addedAt: typeof c?.addedAt === "string" ? c.addedAt.slice(0, 30) : new Date().toISOString(),
      };
    })
    .filter((c): c is Comp => !!c);
}

function cleanCosts(v: unknown, prev: any): DealCosts & { estimateAtBuy?: unknown } {
  const b = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const pick = (k: string) => (k in b ? centsOrNull(b[k]) : centsOrNull(prev?.[k]));
  return { shippingCents: pick("shippingCents"), travelCents: pick("travelCents"), repairsCents: pick("repairsCents"), ...(prev?.estimateAtBuy ? { estimateAtBuy: prev.estimateAtBuy } : {}) };
}

/** One card's worth: the listing, its math, its warnings and (once bought)
 *  the real numbers from its ledger. */
export function finderView(d: any, s: FinderSettings) {
  const comps = cleanComps(d.comps);
  const costs = (d.costs || {}) as DealCosts & { estimateAtBuy?: any };
  const description = String(d.raw?.listingText || "");
  const ev = evaluate({ askingCents: d.askingCents, comps, costs }, s);
  const ledger = (d.ledger || []) as { kind: string; amountCents: number }[];
  const sum = (k: string) => ledger.filter((e) => e.kind === k).reduce((a, e) => a + e.amountCents, 0);
  const status = statusOf(d.state);
  const t = totals(ledger);
  return {
    id: d.id,
    title: d.title,
    category: d.category ?? null,
    askingCents: d.askingCents ?? null,
    sourceUrl: d.sourceUrl ?? null,
    locationText: d.locationText ?? "",
    description,
    condition: String(d.raw?.condition || ""),
    comps,
    costs: { shippingCents: costs.shippingCents ?? null, travelCents: costs.travelCents ?? null, repairsCents: costs.repairsCents ?? null },
    state: d.state,
    status,
    sample: !!d.sample,
    archived: !!d.archivedAt,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    eval: ev,
    warnings: warnings({ title: d.title, description, category: d.category, askingCents: d.askingCents, resaleCents: ev.resale.valueCents }),
    estimateAtBuy: costs.estimateAtBuy ?? null,
    actual: {
      buyCents: sum("purchase") || null,
      sellCents: sum("sale") || null,
      costBasisCents: t.costBasis,
      profitCents: status === "sold" ? t.profit : null,
    },
  };
}

const DEAL_SELECT = {
  id: true, title: true, category: true, askingCents: true, sourceUrl: true, locationText: true, raw: true, comps: true, costs: true,
  state: true, sample: true, archivedAt: true, createdAt: true, updatedAt: true,
  ledger: { select: { kind: true, amountCents: true } },
} as const;

export async function finderHome(userId: string) {
  const [settings, deals, searches, ov] = await Promise.all([
    getSettings(userId),
    prisma.deal.findMany({ where: { userId, archivedAt: null, sourceType: { in: FINDER_SOURCES } }, orderBy: { createdAt: "desc" }, take: 500, select: DEAL_SELECT }),
    prisma.savedSearch.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    overview(userId),
  ]);
  const views = deals.map((d) => finderView(d, settings));
  const open = views.filter((v) => OPEN_STATUSES.includes(v.status));
  const summary = {
    newDeals: views.filter((v) => v.status === "new").length,
    potentialProfitCents: open
      .filter((v) => (v.eval.label === "great" || v.eval.label === "lowball") && (v.eval.headline.profitCents ?? 0) > 0)
      .reduce((a, v) => a + (v.eval.headline.profitCents ?? 0), 0),
    offersPending: views.filter((v) => v.status === "offer_sent").length,
    actualProfitMonthCents: ov.profit.month,
  };
  return { settings, deals: views, searches, summary, hasSample: views.some((v) => v.sample) || searches.some((s) => s.sample), ebay: ebayEnabled() };
}

async function loadDeal(userId: string, id: string) {
  return prisma.deal.findFirst({ where: { id, userId, sourceType: { in: FINDER_SOURCES } }, select: DEAL_SELECT });
}

export async function importListing(userId: string, b: any) {
  const title = text(b?.title, 140);
  if (!title) return fail(400, "bad_request", "Add a title.");
  const rawUrl = text(b?.url, 1000);
  const url = rawUrl ? canonicalListingUrl(rawUrl) : null;
  if (rawUrl && !url) return fail(400, "bad_url", "That doesn't look like a listing link.");
  if (url) {
    const dup = await prisma.deal.findFirst({ where: { userId, sourceUrl: url }, select: { id: true, title: true, archivedAt: true } });
    if (dup) return fail(409, "duplicate", dup.archivedAt ? "You imported this listing before and removed it." : "You've already imported this listing.", { dealId: dup.id, title: dup.title, archived: !!dup.archivedAt });
  }
  const category = isCategory(b?.category) ? b.category : null;
  const deal = await prisma.deal.create({
    data: {
      userId,
      vertical: category === "vehicles" ? "car" : "goods",
      state: "watching",
      title,
      sourceType: "finder_paste",
      sourceUrl: url,
      askingCents: centsOrNull(b?.askingCents),
      locationText: text(b?.location, 80) || null,
      category,
      raw: { listingText: text(b?.description, 5000), condition: text(b?.condition, 40), via: "paste" },
      comps: cleanComps(b?.comps) as any,
      events: { create: { actor: "user", type: "imported", payload: { source: "manual_paste", url } } },
    },
    select: DEAL_SELECT,
  });
  return { ok: true as const, deal: finderView(deal, await getSettings(userId)) };
}

export async function updateListing(userId: string, id: string, b: any) {
  const d = await prisma.deal.findFirst({ where: { id, userId, sourceType: { in: FINDER_SOURCES } }, select: { id: true, raw: true, costs: true } });
  if (!d) return fail(404, "not_found");
  const data: Record<string, unknown> = {};
  if (b?.title !== undefined) {
    const t = text(b.title, 140);
    if (!t) return fail(400, "bad_request", "The title can't be empty.");
    data.title = t;
  }
  if (b?.askingCents !== undefined) data.askingCents = centsOrNull(b.askingCents);
  if (b?.category !== undefined) data.category = isCategory(b.category) ? b.category : null;
  if (b?.location !== undefined) data.locationText = text(b.location, 80) || null;
  if (b?.description !== undefined || b?.condition !== undefined) {
    const raw = (d.raw && typeof d.raw === "object" ? d.raw : {}) as Record<string, unknown>;
    data.raw = { ...raw, ...(b.description !== undefined ? { listingText: text(b.description, 5000) } : {}), ...(b.condition !== undefined ? { condition: text(b.condition, 40) } : {}) };
  }
  if (b?.url !== undefined) {
    const url = b.url ? canonicalListingUrl(b.url) : null;
    if (b.url && !url) return fail(400, "bad_url", "That doesn't look like a listing link.");
    if (url) {
      const dup = await prisma.deal.findFirst({ where: { userId, sourceUrl: url, id: { not: id } }, select: { id: true } });
      if (dup) return fail(409, "duplicate", "Another listing already has that link.", { dealId: dup.id });
    }
    data.sourceUrl = url;
  }
  if (b?.comps !== undefined) data.comps = cleanComps(b.comps);
  if (b?.costs !== undefined) data.costs = cleanCosts(b.costs, d.costs);
  if (b?.archived !== undefined) data.archivedAt = b.archived ? new Date() : null;
  if (!Object.keys(data).length) return fail(400, "bad_request", "Nothing to change.");
  await prisma.deal.update({ where: { id }, data });
  const fresh = await prisma.deal.findFirst({ where: { id, userId }, select: DEAL_SELECT });
  return { ok: true as const, deal: finderView(fresh, await getSettings(userId)) };
}

/** Move to a Finder status, walking the state machine. Bought asks for
 *  the price paid; Sold for the sale price (and the price paid, if it was
 *  never recorded). Those land in the deal's ledger. */
export async function setStatus(userId: string, id: string, b: any) {
  if (!isStatus(b?.status)) return fail(400, "bad_request", "Unknown status.");
  const d = await loadDeal(userId, id);
  if (!d) return fail(404, "not_found");
  const from = (isState(d.state) ? d.state : "watching") as DealState;
  if (statusOf(from) === b.status) return { ok: true as const, deal: finderView(d, await getSettings(userId)) };
  const path = pathTo(from, TARGET_STATE[b.status as keyof typeof TARGET_STATE]);
  if (!path) return fail(409, "bad_move", `A ${STATUS_LABEL[statusOf(from)]} listing can't be moved back to ${STATUS_LABEL[b.status as keyof typeof STATUS_LABEL]}.`);

  const s = await getSettings(userId);
  const buy = centsOrNull(b.buyCents);
  const sell = centsOrNull(b.sellCents);
  const channel = isChannel(b.channel) ? b.channel : "fb_local";
  for (const step of path) {
    const r = await transitionDeal(userId, id, step);
    if (!r.ok) return fail(r.http, "bad_move", r.error);
    if (step === "acquired") {
      await onTransition(userId, id, "acquired", { amountCents: buy ?? undefined });
      const view = finderView(d, s);
      const resale = view.eval.resale.valueCents;
      if (buy !== null && resale !== null) {
        const costs = { ...((d.costs as any) || {}), estimateAtBuy: { buyCents: buy, resaleCents: resale, profitCents: profitAt(buy, resale, view.costs, s), at: new Date().toISOString() } };
        await prisma.deal.update({ where: { id }, data: { costs } });
      }
    }
    if (step === "listed") await onTransition(userId, id, "listed", { listPriceCents: centsOrNull(b.listPriceCents) ?? undefined, channel });
    if (step === "sold") {
      const fees = b.feesCents !== undefined && b.feesCents !== "" ? centsOrNull(b.feesCents) ?? 0 : sell ? sellingFeeCents(sell, s) : 0;
      await onTransition(userId, id, "sold", { amountCents: sell ?? undefined, channel, feesCents: fees });
    }
  }
  const fresh = await loadDeal(userId, id);
  return { ok: true as const, deal: finderView(fresh, s) };
}

/** eBay ACTIVE asking prices as comps (replacing earlier ones). Clearly
 *  marked and discounted by the math — they're not sold prices. */
export async function ebayComps(userId: string, id: string, query: unknown) {
  if (!ebayEnabled()) return fail(501, "ebay_off", "eBay lookup isn't set up. Add EBAY_CLIENT_ID and EBAY_CLIENT_SECRET to turn it on.");
  const d = await prisma.deal.findFirst({ where: { id, userId, sourceType: { in: FINDER_SOURCES } }, select: { id: true, title: true, comps: true } });
  if (!d) return fail(404, "not_found");
  const q = text(query, 100) || d.title;
  let found = await ebayActive(q, { usedOnly: true }).catch(() => null);
  if (!found || found.items.length < 3) found = (await ebayActive(q).catch(() => null)) ?? found;
  if (!found || !found.items.length) return fail(404, "no_results", "eBay had no active listings for that search. Try a shorter search, or add comps by hand.");
  // Drop accessories and bundles: keep prices near eBay's own trimmed median.
  const mid = found.medianCents ?? median(found.items.map((i) => i.priceCents)) ?? 0;
  const kept = found.items.filter((i) => mid === 0 || (i.priceCents >= mid * 0.3 && i.priceCents <= mid * 3));
  const at = found.source.fetchedAt;
  const ebay: Comp[] = kept.map((i, n) => ({ id: `e${Date.now().toString(36)}${n}`, priceCents: i.priceCents, source: "ebay_active", title: i.title, url: i.url, note: i.condition || undefined, addedAt: at }));
  const comps = [...cleanComps(d.comps).filter((c) => c.source !== "ebay_active"), ...ebay].slice(0, MAX_COMPS);
  await prisma.deal.update({ where: { id }, data: { comps: comps as any } });
  const fresh = await loadDeal(userId, id);
  return { ok: true as const, deal: finderView(fresh, await getSettings(userId)), query: q, added: ebay.length, dropped: found.items.length - kept.length, fetchedAt: at };
}

export async function saveSearch(userId: string, b: any) {
  const name = text(b?.name, 60) || text(b?.keyword, 60) || "Saved search";
  const count = await prisma.savedSearch.count({ where: { userId } });
  if (count >= 50) return fail(400, "too_many", "You can keep up to 50 saved searches.");
  const s = await getSettings(userId);
  const search = await prisma.savedSearch.create({
    data: {
      userId,
      name,
      keyword: text(b?.keyword, 100) || null,
      category: isCategory(b?.category) ? b.category : null,
      minPriceCents: centsOrNull(b?.minPriceCents),
      maxPriceCents: centsOrNull(b?.maxPriceCents) ?? s.maxBuyCents,
      locationText: text(b?.locationText, 80) || s.locationText || null,
      marketplaceLocation: (text(b?.marketplaceLocation, 60) || s.marketplaceLocation).replace(/[^a-zA-Z0-9_-]/g, "") || null,
      zip: text(b?.zip, 10).replace(/[^0-9-]/g, "") || s.zip || null,
      radiusMiles: Math.round(Number(b?.radiusMiles)) > 0 ? Math.min(500, Math.round(Number(b.radiusMiles))) : s.radiusMiles,
    },
  });
  return { ok: true as const, search };
}

export async function deleteSearch(userId: string, id: string) {
  const r = await prisma.savedSearch.deleteMany({ where: { id, userId } });
  return r.count ? { ok: true as const } : fail(404, "not_found");
}

/* ---- sample data: clearly marked, removable in one click ---- */

const m = (...d: number[]) => d.map((x, i) => ({ id: `s${i}`, priceCents: x * 100, source: "manual", note: "Sample comp", addedAt: new Date().toISOString() }));
const SAMPLE_DEALS = [
  { title: "Dyson V11 Torque Drive cordless vacuum", category: "electronics", asking: 90, location: "Sample City", comps: m(210, 225, 190, 240, 205), description: "Works great, holds a full charge (about 45 min on eco). Comes with the wall dock, crevice tool and the motorbar head. Selling because we upgraded." },
  { title: "Herman Miller Aeron chair, size B", category: "furniture", asking: 350, location: "Sample City", comps: m(520, 600, 575, 650), description: "Fully adjustable with the lumbar pad. Mesh is in great shape, one small scuff on the base. Pickup only, from a smoke-free home office." },
  { title: "DeWalt 20V MAX drill + impact driver kit, 2 batteries", category: "tools", asking: 180, location: "Sample City", comps: m(190, 210, 175), description: "Both tools work perfectly. Includes two 2.0Ah batteries, charger and the hard case. Light wear from a home project." },
  { title: "iPhone 13 128GB — iCloud locked, for parts", category: "phones", asking: 150, location: "Sample City", comps: m(380, 410, 395), description: "Screen is perfect but it's iCloud locked to the previous owner. Selling for parts. Shipping only, deposit required to hold." },
  { title: "Trek FX 2 hybrid bike, medium frame", category: "bikes", asking: 250, location: "Sample City", comps: [], description: "Rides smooth, new tires last spring, shifts cleanly. Small scratch on the top tube. Medium frame fits about 5'6\" to 5'11\"." },
  { title: "Grey sectional sofa, pet-free home", category: "furniture", asking: 400, location: "Sample City", comps: m(300, 350), description: "L-shaped sectional, about 4 years old. No stains or tears, cushions still firm. You'll need a truck and two people." },
  { title: "Nintendo Switch OLED with 3 games", category: "electronics", asking: 220, location: "Sample City", comps: m(260, 280, 250), description: "White OLED model, screen protector since day one. Includes Mario Kart 8, Zelda BOTW and Animal Crossing plus the dock and Joy-Cons.", state: "offer_sent" },
];

export async function loadSample(userId: string) {
  const existing = await prisma.deal.count({ where: { userId, sample: true } });
  if (existing) return { ok: true as const, created: 0 };
  const s = await getSettings(userId);
  await prisma.$transaction([
    ...SAMPLE_DEALS.map((x) =>
      prisma.deal.create({
        data: {
          userId, vertical: "goods", state: x.state || "watching", title: x.title, sourceType: "finder_sample", sample: true,
          askingCents: x.asking * 100, locationText: x.location, category: x.category, comps: x.comps as any,
          raw: { listingText: x.description, condition: "Used - good", via: "sample" },
          events: { create: { actor: "system", type: "sample_loaded", payload: {} } },
        },
      })
    ),
    prisma.savedSearch.create({ data: { userId, name: "DeWalt tools under $150", keyword: "dewalt", category: "tools", maxPriceCents: 15000, marketplaceLocation: s.marketplaceLocation || null, zip: s.zip || null, radiusMiles: s.radiusMiles, sample: true } }),
    prisma.savedSearch.create({ data: { userId, name: "Herman Miller chairs", keyword: "herman miller", category: "furniture", maxPriceCents: 40000, marketplaceLocation: s.marketplaceLocation || null, zip: s.zip || null, radiusMiles: s.radiusMiles, sample: true } }),
  ]);
  return { ok: true as const, created: SAMPLE_DEALS.length };
}

export async function removeSample(userId: string) {
  const [deals, searches] = await prisma.$transaction([
    prisma.deal.deleteMany({ where: { userId, sample: true } }),
    prisma.savedSearch.deleteMany({ where: { userId, sample: true } }),
  ]);
  return { ok: true as const, deals: deals.count, searches: searches.count };
}
