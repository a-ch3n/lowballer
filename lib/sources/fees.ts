import { auctionFees } from "@/lib/dealMath";

/* Selling-fee tables, US. Static config, each channel with the date it was
   checked and where. Re-check quarterly: platforms change these often, and
   a stale table silently skews every profit number. Values in cents. */

export type Channel = "ebay" | "mercari" | "poshmark" | "fb_shipped" | "fb_local" | "offerup_local" | "craigslist" | "private_sale";

export const FEES_CHECKED = "2026-12-09";

export const CHANNELS: Record<Channel, { label: string; note: string; sources: string[]; fee: (saleCents: number, shipCents: number) => number }> = {
  ebay: {
    label: "eBay",
    note: "Most categories: 13.6% of the total (item + shipping + tax) up to $7,500, 2.35% above, plus $0.30 per order ($0.40 over $10). Some categories are 2.5–15.3%; store subscribers pay less.",
    sources: ["https://www.ebay.com/help/selling/fees-credits-invoices/selling-fees?id=4822", "https://www.ebay.com/sellercenter/selling/start-selling-on-ebay/seller-fees"],
    fee: (sale, ship) => {
      const total = sale + ship;
      const pct = Math.min(total, 750_000) * 0.136 + Math.max(0, total - 750_000) * 0.0235;
      return Math.round(pct + (total > 1000 ? 40 : 30));
    },
  },
  mercari: {
    label: "Mercari",
    note: "10% of item price + buyer-paid shipping on listings created or updated since Jan 6, 2025; no separate processing fee. Instant cash-out costs extra.",
    sources: ["https://www.mercari.com/us/help_center/article/169/", "https://www.mercari.com/us/help_center/article/2518"],
    fee: (sale, ship) => Math.round((sale + ship) * 0.1),
  },
  poshmark: {
    label: "Poshmark",
    note: "Flat $2.95 under $15, 20% at $15 and up (buyer pays shipping). From third-party 2026 guides — no official fee page was found.",
    sources: ["https://blog.vendoo.co/everything-you-need-to-know-about-poshmark-selling-fees"],
    fee: (sale) => (sale < 1500 ? 295 : Math.round(sale * 0.2)),
  },
  fb_shipped: {
    label: "Facebook Marketplace (shipped)",
    note: "10% of the order total (item + shipping + tax), $0.80 minimum, on orders paid through Facebook checkout.",
    sources: ["https://www.spocket.co/blogs/facebook-marketplace-fees"],
    fee: (sale, ship) => Math.max(80, Math.round((sale + ship) * 0.1)),
  },
  fb_local: { label: "Facebook Marketplace (local)", note: "No selling fee for local pickup paid in person.", sources: ["https://www.spocket.co/blogs/facebook-marketplace-fees"], fee: () => 0 },
  offerup_local: {
    label: "OfferUp (local)",
    note: "No selling fee for local sales. Sources conflict on whether OfferUp still offers shipping, so shipped sales aren't modeled.",
    sources: ["https://crosslist.com/blog/offerup-seller-fees"],
    fee: () => 0,
  },
  craigslist: { label: "Craigslist", note: "Free for most for-sale categories (cars and trucks by owner carry a small posting fee).", sources: ["https://www.craigslist.org/about/help/posting_fees"], fee: () => 0 },
  private_sale: { label: "Private sale", note: "No platform fee.", sources: [], fee: () => 0 },
};

export const isChannel = (c: unknown): c is Channel => typeof c === "string" && c in CHANNELS;

export function sellerFeeCents(channel: Channel, saleCents: number, shipCents = 0): number {
  return CHANNELS[channel].fee(Math.max(0, saleCents), Math.max(0, shipCents));
}

/** Copart-style buyer fee estimate (same tiers as lib/dealMath.js), in cents. */
export const auctionBuyerFeeCents = (bidCents: number) => Math.round(auctionFees(bidCents / 100) * 100);

/** Public view of the tables (for the UI's "where does this number come from"). */
export const feeTable = () =>
  Object.entries(CHANNELS).map(([id, c]) => ({ id, label: c.label, note: c.note, sources: c.sources, checked: FEES_CHECKED }));
