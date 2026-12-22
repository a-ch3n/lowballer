import { isPro } from "@/lib/entitlements";
import { downloadPhotos, freeBudgetOk, getListing, linkScanAccess, listingText, parseListingUrl } from "@/lib/listingFetch";
import { rateLimit } from "@/lib/rateLimit";

/* Facebook Marketplace link scans, shared by /api/listing (the appraiser),
   the Deal Board's "Track a listing" and a deal's "Load from link". Same
   gate (LINK_SCAN_MODE), limits and shared vendor budget everywhere. The
   listing is loaded ONLY through the vendor in lib/listingFetch.js. */

const FAIL: Record<string, { http: number; detail: string }> = {
  not_found: { http: 404, detail: "That listing couldn't be found — it may be sold, removed, or private." },
  unavailable: { http: 502, detail: "Couldn't load that listing right now." },
  vendor_account: { http: 503, detail: "Link scans are temporarily unavailable." },
  busy: { http: 503, detail: "Link scans are busy right now." },
  share_unresolved: {
    http: 422,
    detail: "That share link couldn't be opened. Try the link from your browser's address bar instead (it has /marketplace/item/ in it).",
  },
};

export type Scanned = {
  listing: { url: string; title: string; price: number | null; location: string; sold: boolean; pending: boolean; photoCount: number };
  text: string;
  images: { data: string; type: string }[];
  photosSkipped: number;
  cached: boolean;
};

export type ScanResult = { ok: true; value: Scanned } | { ok: false; http: number; body: Record<string, unknown> };

export const isFacebookLink = (s: unknown) =>
  typeof s === "string" && /(?:^|[\s/.])(?:facebook\.com|fb\.com|fb\.me)\//i.test(s);

export async function scanListing({ user, ip, url, photos = true }: { user: any; ip: string; url: unknown; photos?: boolean }): Promise<ScanResult> {
  const ipLimit = await rateLimit(`listing-ip:${ip}`, { max: 20, windowMs: 15 * 60 * 1000 });
  if (!ipLimit.ok) return { ok: false, http: 429, body: { error: "rate_limited", detail: "Too many link scans. Try again in a few minutes." } };

  const pro = await isPro(user);
  const access = linkScanAccess(user, pro);
  if (access === "pro_only") return { ok: false, http: 402, body: { error: "pro_required", detail: "Reading Marketplace links is a Pro feature." } };
  if (access !== "on") return { ok: false, http: user ? 403 : 401, body: { error: user ? "link_scan_off" : "auth" } };

  const target = parseListingUrl(url);
  if (!target) {
    return {
      ok: false,
      http: 400,
      body: { error: "bad_url", detail: "Paste a Facebook Marketplace listing link — a facebook.com/marketplace/item/… link or one copied from the app's Share button." },
    };
  }

  // Each uncached scan costs a vendor credit; these bound it.
  if (user) {
    const userLimit = await rateLimit(`listing-user:${user.id}`, { max: 30, windowMs: 60 * 60 * 1000 });
    if (!userLimit.ok) return { ok: false, http: 429, body: { error: "rate_limited", detail: "Too many link scans this hour. Upload screenshots instead." } };
  }
  if (!pro) {
    const daily = await rateLimit(`listing-free:${ip}`, { max: 10, windowMs: 24 * 60 * 60 * 1000 });
    if (!daily.ok) return { ok: false, http: 429, body: { error: "rate_limited", detail: "That's the daily limit for link scans.", fallback: "screenshots" } };
  }

  const out: any = await getListing(target, { beforeVendor: pro ? undefined : freeBudgetOk });
  if (!out.ok) {
    const f = FAIL[out.reason] || FAIL.unavailable;
    return { ok: false, http: f.http, body: { error: out.reason, detail: f.detail, fallback: "screenshots" } };
  }
  const { listing } = out;
  const dl = photos ? await downloadPhotos(listing.photos) : { images: [], skipped: 0 };
  return {
    ok: true,
    value: {
      listing: {
        url: out.itemId ? `https://www.facebook.com/marketplace/item/${out.itemId}/` : target.url,
        title: listing.title,
        price: listing.price,
        location: listing.location,
        sold: listing.sold,
        pending: listing.pending,
        photoCount: listing.photos.length,
      },
      text: listingText(listing),
      images: dl.images,
      photosSkipped: dl.skipped,
      cached: out.cached,
    },
  };
}

/** "car" when the title reads like "2014 Honda Civic", else "goods". */
export async function guessVertical(title: string): Promise<"car" | "goods"> {
  const { MAKES } = await import("@/lib/os/inbound");
  return MAKES.test(title) ? "car" : "goods";
}

/** Writes a scanned listing onto a deal: title (when asked, or when the deal
 *  has none worth keeping), price, location, link, the listing text (kept in
 *  `raw` for analyses and the risk check) and photos (private Blob, if on). */
export async function applyScanToDeal(userId: string, dealId: string, s: Scanned, { title = false } = {}) {
  const { prisma } = await import("@/lib/db");
  const { storePhotos } = await import("@/lib/storage/photos");
  const d = await prisma.deal.findFirst({ where: { id: dealId, userId }, select: { id: true, raw: true, title: true } });
  if (!d) return null;
  const l = s.listing;
  const raw = { ...((d.raw as any) || {}), listingText: s.text, listing: { ...l, scannedAt: new Date().toISOString() } };
  await prisma.$transaction([
    prisma.deal.update({
      where: { id: d.id },
      data: {
        ...(title && l.title ? { title: l.title.slice(0, 200) } : {}),
        ...(l.price ? { askingCents: Math.round(l.price * 100) } : {}),
        ...(l.location ? { locationText: l.location.slice(0, 120), lat: null, lng: null } : {}),
        sourceUrl: l.url,
        raw,
      },
    }),
    prisma.dealEvent.create({
      data: { dealId: d.id, actor: "user", type: "link_loaded", payload: { price: l.price, sold: l.sold, pending: l.pending, photos: s.images.length } },
    }),
  ]);
  if (s.images.length) await storePhotos(userId, d.id, s.images).catch((e: unknown) => console.error("scan photos:", e));
  return d.id;
}
