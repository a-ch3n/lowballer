/* Finder settings: where you hunt, what you buy, and the numbers a deal has
   to clear. Pure — no imports — so the deal math and its tests can use it.
   Money is integer cents; rates are fractions (0.4 = 40%). */

export const CATEGORIES = [
  { id: "electronics", label: "Electronics" },
  { id: "phones", label: "Phones & tablets" },
  { id: "computers", label: "Computers" },
  { id: "tools", label: "Tools" },
  { id: "furniture", label: "Furniture" },
  { id: "bikes", label: "Bikes" },
  { id: "appliances", label: "Appliances" },
  { id: "sports", label: "Sports & outdoors" },
  { id: "instruments", label: "Musical instruments" },
  { id: "toys", label: "Toys & games" },
  { id: "home", label: "Home & garden" },
  { id: "vehicles", label: "Vehicles" },
  { id: "other", label: "Other" },
] as const;
export type CategoryId = (typeof CATEGORIES)[number]["id"];
export const isCategory = (c: unknown): c is CategoryId => typeof c === "string" && CATEGORIES.some((x) => x.id === c);
export const categoryLabel = (c: string | null | undefined) => CATEGORIES.find((x) => x.id === c)?.label ?? "Uncategorized";

export type FinderSettings = {
  /** Shown to you; also the city in offer messages. */
  locationText: string;
  /** Facebook's own location for search links: a city slug ("austin") or
   *  numeric location id, copied from your Marketplace address bar. */
  marketplaceLocation: string;
  zip: string;
  radiusMiles: number;
  categories: CategoryId[];
  /** Never offer more than this (null = no cap). */
  maxBuyCents: number | null;
  minProfitCents: number;
  minRoi: number;
  /** Selling fees on the resale price: percent + fixed per sale. */
  feePct: number;
  feeFixedCents: number;
  /** Default per-deal costs (each deal can override). */
  shippingCents: number;
  travelCents: number;
  repairsCents: number;
  /** eBay active asking prices are discounted by this before use. */
  activeDiscount: number;
  /** Opening offer = this share of the max offer. */
  openingPct: number;
  /** "Lowball opportunity" when the max offer is at least this share of asking. */
  lowballFloor: number;
};

export const DEFAULT_SETTINGS: FinderSettings = {
  locationText: "",
  marketplaceLocation: "",
  zip: "",
  radiusMiles: 25,
  categories: [],
  maxBuyCents: null,
  minProfitCents: 4000,
  minRoi: 0.4,
  // eBay's most common final value fee (13.25% + $0.40 per order). Set it
  // to 0 if you resell locally for cash.
  feePct: 0.1325,
  feeFixedCents: 40,
  shippingCents: 0,
  travelCents: 0,
  repairsCents: 0,
  activeDiscount: 0.15,
  openingPct: 0.75,
  lowballFloor: 0.6,
};

const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
const centsIn = (v: unknown, fallback: number, max = 10_000_000) => {
  const n = num(v);
  return Number.isFinite(n) && n >= 0 ? Math.min(Math.round(n), max) : fallback;
};
const rateIn = (v: unknown, fallback: number, max = 1) => {
  const n = num(v);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : fallback;
};
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Anything in → valid settings out. Unknown or bad values fall back to defaults. */
export function cleanSettings(input: unknown): FinderSettings {
  const b = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  // Missing, empty or invalid = no cap.
  const maxBuy = centsIn(b.maxBuyCents, -1);
  return {
    locationText: text(b.locationText, 80),
    marketplaceLocation: text(b.marketplaceLocation, 60).replace(/[^a-zA-Z0-9_-]/g, ""),
    zip: text(b.zip, 10).replace(/[^0-9-]/g, ""),
    radiusMiles: Math.round(rateIn(b.radiusMiles, d.radiusMiles, 500)) || d.radiusMiles,
    categories: Array.isArray(b.categories) ? Array.from(new Set(b.categories.filter(isCategory))) : [],
    maxBuyCents: maxBuy > 0 ? maxBuy : null,
    minProfitCents: centsIn(b.minProfitCents, d.minProfitCents),
    minRoi: rateIn(b.minRoi, d.minRoi, 10),
    feePct: rateIn(b.feePct, d.feePct, 0.9),
    feeFixedCents: centsIn(b.feeFixedCents, d.feeFixedCents, 100_000),
    shippingCents: centsIn(b.shippingCents, d.shippingCents),
    travelCents: centsIn(b.travelCents, d.travelCents),
    repairsCents: centsIn(b.repairsCents, d.repairsCents),
    activeDiscount: rateIn(b.activeDiscount, d.activeDiscount, 0.9),
    openingPct: rateIn(b.openingPct, d.openingPct, 1) || d.openingPct,
    lowballFloor: rateIn(b.lowballFloor, d.lowballFloor, 1),
  };
}
