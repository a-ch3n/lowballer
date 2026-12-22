/* Quick import: turn text you copied from a listing into fields you can
   correct before saving. Pure — it never fetches anything. */

import type { CategoryId } from "./settings";

export type Parsed = {
  title: string;
  priceCents: number | null;
  location: string;
  condition: string;
  description: string;
  category: CategoryId | null;
};

const NOISE = new RegExp(
  "^(" +
    [
      "marketplace", "message", "send", "send seller a message", "hello, is this (still )?available\\??", "is this (still )?available\\??",
      "save", "share", "see more", "see less", "details", "description", "seller information", "seller details", "location is approximate",
      "today'?s picks", "sponsored", "buy now", "make offer", "follow", "report( listing)?", "more", "\\.\\.\\.", "see translation",
      "joined facebook in \\d{4}", "highly rated", "responsive", "seller's other listings",
    ].join("|") +
    ")$",
  "i"
);

const PRICE_LINE = /^(?:US)?\$\s?([\d,]+(?:\.\d{1,2})?)(?:\s|$|\$|·)/i;

export function parsePrice(s: string): number | null {
  const m = String(s).match(/\$\s?([\d,]+(?:\.\d{1,2})?)/);
  if (m) {
    const n = Number(m[1].replace(/,/g, ""));
    return Number.isFinite(n) ? Math.round(n * 100) : null;
  }
  return /^\s*free\s*$/i.test(String(s)) ? 0 : null;
}

const CATEGORY_WORDS: [CategoryId, RegExp][] = [
  ["phones", /\b(iphone|galaxy s\d|pixel \d|smart ?phone|ipad|tablet|apple watch)\b/i],
  ["computers", /\b(macbook|laptop|imac|desktop pc|gaming pc|chromebook|thinkpad|monitor|gpu|graphics card)\b/i],
  ["electronics", /\b(tv|television|speaker|headphones|airpods|camera|lens|drone|playstation|ps[45]|xbox|nintendo|switch|soundbar|receiver|vinyl|turntable|dyson|vacuum)\b/i],
  ["tools", /\b(drill|impact driver|saw|sander|grinder|dewalt|milwaukee|makita|ryobi|craftsman|tool ?box|compressor|generator|welder|snap-?on)\b/i],
  ["bikes", /\b(bike|bicycle|e-?bike|road bike|mountain bike|bmx|trek|specialized|cannondale)\b/i],
  ["furniture", /\b(sofa|couch|sectional|chair|aeron|desk|table|dresser|bed ?frame|bookshelf|cabinet|nightstand|ottoman|recliner)\b/i],
  ["appliances", /\b(washer|dryer|fridge|refrigerator|freezer|microwave|dishwasher|stove|range|air fryer|kitchenaid|mixer)\b/i],
  ["instruments", /\b(guitar|bass|amp|amplifier|piano|keyboard|drum|violin|fender|gibson|yamaha)\b/i],
  ["sports", /\b(kayak|paddle ?board|golf|treadmill|peloton|weights|dumbbells|skis?|snowboard|tent)\b/i],
  ["toys", /\b(lego|toy|board game|pokemon|funko|hot wheels)\b/i],
  ["vehicles", /\b(car|truck|suv|sedan|motorcycle|atv|utv|trailer|boat|camper)\b/i],
  ["home", /\b(rug|lamp|mirror|planter|grill|patio|mower|snow ?blower)\b/i],
];

export function guessCategory(text: string): CategoryId | null {
  for (const [id, re] of CATEGORY_WORDS) if (re.test(text)) return id;
  return null;
}

export function parsePasted(raw: string): Parsed {
  const lines = String(raw || "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const keep = lines.filter((l) => !NOISE.test(l));

  let priceIdx = keep.findIndex((l) => PRICE_LINE.test(l) || /^free$/i.test(l));
  const priceCents = priceIdx >= 0 ? parsePrice(keep[priceIdx]) : (() => {
    const m = keep.find((l) => /\$\s?\d/.test(l));
    return m ? parsePrice(m) : null;
  })();

  const isMeta = (l: string) => /^listed\b/i.test(l) || /^condition\b/i.test(l) || /^(new|used)( - .+)?$/i.test(l);
  const titleIdx = (() => {
    const before = keep.slice(0, priceIdx >= 0 ? priceIdx : keep.length).findIndex((l) => l.length >= 3 && !isMeta(l) && !PRICE_LINE.test(l));
    return before >= 0 ? before : keep.findIndex((l, i) => i !== priceIdx && l.length >= 3 && !isMeta(l));
  })();
  const title = titleIdx >= 0 ? keep[titleIdx].replace(/\s*[-–|·]\s*facebook marketplace$/i, "").slice(0, 140) : "";

  let location = "";
  const listed = keep.find((l) => /^listed\b.*\bin\b/i.test(l));
  if (listed) location = listed.replace(/^listed\b.*?\bin\s+/i, "").trim();
  else {
    const cityLine = keep.find((l) => /^[A-Z][A-Za-z .'-]+, [A-Z]{2}$/.test(l));
    if (cityLine) location = cityLine;
  }

  let condition = "";
  const ci = lines.findIndex((l) => /^condition$/i.test(l));
  if (ci >= 0 && lines[ci + 1]) condition = lines[ci + 1];
  else {
    const m = String(raw).match(/condition[:\s]+((?:new|used)(?: - [a-z ]+)?)/i);
    if (m) condition = m[1].trim();
  }

  let description = "";
  const di = lines.findIndex((l) => /^description$/i.test(l));
  const stop = (l: string) => /^(seller information|seller details|location is approximate|message|send seller a message|today'?s picks)$/i.test(l);
  if (di >= 0) {
    const rest = lines.slice(di + 1);
    const end = rest.findIndex(stop);
    description = (end >= 0 ? rest.slice(0, end) : rest).filter((l) => !NOISE.test(l)).join("\n");
  } else {
    const used = new Set([titleIdx, priceIdx]);
    description = keep
      .filter((l, i) => !used.has(i) && !isMeta(l) && l !== location && l !== condition && !stop(l))
      .join("\n");
  }

  return {
    title,
    priceCents,
    location: location.slice(0, 80),
    condition: condition.slice(0, 40),
    description: description.slice(0, 5000),
    category: guessCategory(`${title}\n${description}`),
  };
}

/**
 * One stable URL per listing, for duplicate detection. Facebook item links
 * become https://www.facebook.com/marketplace/item/<id>/ (tracking params
 * dropped); other links lose their query string and fragment. Share links
 * (facebook.com/share/…) are opaque without asking Facebook, which this
 * never does, so they're kept as-is. Null for anything that isn't http(s).
 */
export function canonicalListingUrl(raw: string | null | undefined): string | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  const found = s.match(/https?:\/\/[^\s<>"']+/i)?.[0] ?? (/^[\w.-]+\.[a-z]{2,}\//i.test(s) ? `https://${s}` : null);
  if (!found) return null;
  let u: URL;
  try {
    u = new URL(found);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.|web\.)/, "");
  const item = u.pathname.match(/\/marketplace\/item\/(\d{5,25})/);
  if ((host === "facebook.com" || host.endsWith(".facebook.com")) && item) return `https://www.facebook.com/marketplace/item/${item[1]}/`;
  const path = u.pathname.replace(/\/+$/, "") || "/";
  return `https://${host === "facebook.com" ? "www.facebook.com" : u.hostname.toLowerCase()}${path}`.slice(0, 500);
}
