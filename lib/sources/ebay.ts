import { cached, getJson } from "./cache";

/* eBay Browse API — ACTIVE listings only (sold history is the gated
   Marketplace Insights API). Needs an eBay developer app:
   EBAY_CLIENT_ID / EBAY_CLIENT_SECRET (production keys). Uses an
   application token (client credentials), cached in memory. */

let token: { value: string; exp: number } | null = null;

export const ebayEnabled = () => !!(process.env.EBAY_CLIENT_ID && process.env.EBAY_CLIENT_SECRET);

async function appToken(): Promise<string> {
  if (token && token.exp > Date.now() + 60_000) return token.value;
  const basic = Buffer.from(`${process.env.EBAY_CLIENT_ID}:${process.env.EBAY_CLIENT_SECRET}`).toString("base64");
  const res = await fetch("https://api.ebay.com/identity/v1/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${basic}` },
    body: "grant_type=client_credentials&scope=" + encodeURIComponent("https://api.ebay.com/oauth/api_scope"),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`ebay oauth ${res.status}`);
  const d = await res.json();
  token = { value: d.access_token, exp: Date.now() + Number(d.expires_in || 7200) * 1000 };
  return token.value;
}

export type EbayActive = {
  query: string;
  count: number;
  medianCents: number | null;
  lowCents: number | null;
  highCents: number | null;
  items: { title: string; priceCents: number; url: string; condition: string }[];
  source: { name: string; url: string; fetchedAt: string };
};

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

/** Active "Buy It Now" listings for a query (US). Null when off or failing. */
export async function ebayActive(query: string, { usedOnly = false } = {}): Promise<EbayActive | null> {
  const q = query.trim().replace(/\s+/g, " ").slice(0, 100);
  if (!ebayEnabled() || q.length < 3) return null;
  const filter = ["buyingOptions:{FIXED_PRICE}", "priceCurrency:USD", ...(usedOnly ? ["conditions:{USED}"] : [])].join(",");
  const url = `https://api.ebay.com/buy/browse/v1/item_summary/search?q=${encodeURIComponent(q)}&limit=40&filter=${encodeURIComponent(filter)}`;
  const hit = await cached(`ebay:active:${usedOnly ? "u" : "a"}:${q.toLowerCase()}`, "ebay-browse", 6 * 60 * 60 * 1000, async () => {
    const d = await getJson(url, { headers: { authorization: `Bearer ${await appToken()}`, "x-ebay-c-marketplace-id": "EBAY_US" } });
    const items = (d?.itemSummaries || [])
      .map((it: any) => ({
        title: String(it.title || "").slice(0, 140),
        priceCents: Math.round(Number(it.price?.value) * 100),
        url: String(it.itemWebUrl || ""),
        condition: String(it.condition || ""),
      }))
      .filter((it: any) => it.priceCents > 0 && it.url.startsWith("https://"));
    // Trim the extremes (accessories, bundles, parts) before summarizing.
    const prices = items.map((i: any) => i.priceCents).sort((a: number, b: number) => a - b);
    const cut = Math.floor(prices.length * 0.1);
    const core = prices.slice(cut, prices.length - cut || undefined);
    return { query: q, count: Number(d?.total) || items.length, medianCents: median(core), lowCents: core[0] ?? null, highCents: core[core.length - 1] ?? null, items: items.slice(0, 12) };
  });
  if (!hit) return null;
  return { ...(hit.value as any), source: { name: "eBay active listings", url: `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q)}`, fetchedAt: hit.fetchedAt } };
}
