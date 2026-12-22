/* Every outbound search link the Finder builds lives here: Facebook
   Marketplace saved searches and eBay sold-listing searches. These only
   build URLs for YOU to open in a new tab — nothing here fetches them.

   Facebook doesn't document Marketplace URLs. The parameters below are the
   ones commonly observed in its own search pages (Dec 2026); if Facebook
   changes them the link still opens Marketplace, just with fewer filters.
   What can't be set by URL is returned in `notApplied`, so the UI can say so. */

export type SavedSearchInput = {
  keyword?: string | null;
  category?: string | null;
  minPriceCents?: number | null;
  maxPriceCents?: number | null;
  /** Facebook location: city slug ("austin") or numeric location id. */
  marketplaceLocation?: string | null;
  zip?: string | null;
  radiusMiles?: number | null;
};

/** Our categories → Facebook's category path, only where the path is
 *  commonly observed. Others are searched by keyword instead. */
const FB_CATEGORY: Record<string, string> = {
  electronics: "electronics",
  furniture: "furniture",
  vehicles: "vehicles",
};

export type BuiltUrl = { url: string; applied: string[]; notApplied: { filter: string; why: string }[] };

const dollars = (c: number) => String(Math.floor(c / 100));

export function marketplaceSearchUrl(s: SavedSearchInput): BuiltUrl {
  const applied: string[] = [];
  const notApplied: BuiltUrl["notApplied"] = [];
  const loc = (s.marketplaceLocation || "").replace(/[^a-zA-Z0-9_-]/g, "");
  const keyword = (s.keyword || "").trim().slice(0, 100);
  const slug = s.category ? FB_CATEGORY[s.category] : undefined;
  const params = new URLSearchParams();

  let path: string;
  if (keyword) {
    path = loc ? `/marketplace/${loc}/search/` : "/marketplace/search/";
    params.set("query", keyword);
    applied.push("keyword");
    if (s.category) notApplied.push({ filter: "category", why: "Facebook's search links take a keyword or a category, not both — the keyword is used." });
  } else if (slug) {
    path = loc ? `/marketplace/${loc}/${slug}/` : `/marketplace/category/${slug}/`;
    applied.push("category");
  } else {
    path = loc ? `/marketplace/${loc}/` : "/marketplace/";
    if (s.category) notApplied.push({ filter: "category", why: "This category has no known Facebook link — add a keyword instead." });
  }
  if (loc) applied.push("location");
  else notApplied.push({ filter: "location", why: "Not set — Facebook uses the location saved in your account. Add your Marketplace city in Finder settings." });

  if (s.minPriceCents != null && s.minPriceCents > 0) {
    params.set("minPrice", dollars(s.minPriceCents));
    applied.push("min price");
  }
  if (s.maxPriceCents != null && s.maxPriceCents > 0) {
    params.set("maxPrice", dollars(s.maxPriceCents));
    applied.push("max price");
  }
  if (keyword) params.set("exact", "false");
  params.set("sortBy", "creation_time_descend");

  if (s.zip) notApplied.push({ filter: "ZIP code", why: "Facebook links locate by its own city or location id, not ZIP. Set the ZIP in Marketplace's location picker." });
  if (s.radiusMiles) notApplied.push({ filter: "radius", why: "Facebook keeps the radius you set in its location picker; it can't be set reliably by link." });

  const qs = params.toString();
  return { url: `https://www.facebook.com${path}${qs ? `?${qs}` : ""}`, applied, notApplied };
}

/** eBay's own sold-and-completed search for an item (opens in a new tab). */
export function ebaySoldSearchUrl(query: string): string {
  const q = String(query || "").replace(/\s+/g, " ").trim().slice(0, 100);
  return `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q)}&LH_Sold=1&LH_Complete=1`;
}
