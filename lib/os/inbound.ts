import crypto from "crypto";

/* Email intake (ARCHITECTURE-OS.md §4). Each user gets a private address,
   <local>+<token>@<domain>, built from INBOUND_ADDRESS (the Postmark
   inbound address or your own domain pointed at Postmark). Forwarded alert
   emails (Facebook, Craigslist, OfferUp, eBay saved searches, Copart, IAAI…)
   become Watching deals. Only listing links are read — never anything that
   would need the user's login. */

export const inboundEnabled = () => !!(process.env.INBOUND_ADDRESS && process.env.INBOUND_WEBHOOK_SECRET);

export const newInboundToken = () => crypto.randomBytes(9).toString("base64url").replace(/[-_]/g, "x").toLowerCase();

export function inboundAddress(token: string | null | undefined): string | null {
  const base = process.env.INBOUND_ADDRESS;
  if (!base || !token) return null;
  const [local, domain] = base.split("@");
  return domain ? `${local}+${token}@${domain}` : null;
}

/** Senders we parse besides the account's own address (auto-forwarding keeps
 *  the original sender). */
const ALERT_SENDERS = /@(.+\.)?(facebookmail\.com|facebook\.com|craigslist\.org|offerup\.com|ebay\.com|copart\.com|iaai\.com|mercari\.com|mail\.mercari\.com)$/i;

export function senderAllowed(from: string, accountEmail: string): boolean {
  const f = from.trim().toLowerCase();
  return f === accountEmail.trim().toLowerCase() || ALERT_SENDERS.test(f);
}

type Found = { url: string; title: string; askingCents: number | null; vertical: "car" | "salvage" | "goods"; listingId: string };

const PATTERNS: { re: RegExp; canon: (m: RegExpMatchArray) => string; vertical?: "salvage" }[] = [
  { re: /facebook\.com\/marketplace\/item\/(\d{6,})/i, canon: (m) => `https://www.facebook.com/marketplace/item/${m[1]}/` },
  { re: /([a-z0-9-]+)\.craigslist\.org\/(?:[a-z0-9-]+\/)*([a-z0-9-]+\/)?d\/[a-z0-9-]+\/(\d{8,})\.html/i, canon: (m) => m[0].startsWith("http") ? m[0] : `https://${m[0]}` },
  { re: /offerup\.com\/item\/detail\/([A-Za-z0-9-]{6,})/i, canon: (m) => `https://offerup.com/item/detail/${m[1]}` },
  { re: /ebay\.com\/itm\/(?:[^/\s"'<>]*\/)?(\d{9,})/i, canon: (m) => `https://www.ebay.com/itm/${m[1]}` },
  { re: /mercari\.com\/us\/item\/(m\d{6,})/i, canon: (m) => `https://www.mercari.com/us/item/${m[1]}/` },
  { re: /copart\.com\/lot\/(\d{6,})/i, canon: (m) => `https://www.copart.com/lot/${m[1]}`, vertical: "salvage" },
  { re: /iaai\.com\/VehicleDetail\/(\d{6,})/i, canon: (m) => `https://www.iaai.com/VehicleDetail/${m[1]}`, vertical: "salvage" },
];

export const MAKES = /\b(19[5-9]\d|20[0-4]\d)\s+(acura|audi|bmw|buick|cadillac|chevrolet|chevy|chrysler|dodge|fiat|ford|gmc|honda|hyundai|infiniti|jeep|kia|lexus|lincoln|mazda|mercedes|mini|mitsubishi|nissan|porsche|ram|subaru|tesla|toyota|volkswagen|vw|volvo)\b/i;

const NAMED: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", middot: "·", bull: "•", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
const decodeEntities = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });

/** Unwraps redirect wrappers (l.facebook.com/l.php?u=…, Gmail, Outlook safelinks). */
function unwrap(u: string): string {
  try {
    const url = new URL(u);
    for (const k of ["u", "url", "q", "target"]) {
      const v = url.searchParams.get(k);
      if (v && /^https?:\/\//.test(v)) return unwrap(v);
    }
  } catch {}
  return u;
}

const priceIn = (s: string) => {
  const m = s.match(/\$\s?(\d{1,3}(?:,\d{3})+|\d{1,7})(?:\.\d{2})?/);
  return m ? Number(m[1].replace(/,/g, "")) * 100 : null;
};

/** Listing links in an email, with a title and price from the link text or
 *  the surrounding line. At most 20. */
export function findListings(subject: string, text: string, html: string): Found[] {
  const out = new Map<string, Found>();
  const candidates: { href: string; label: string }[] = [];
  const a = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (let m; (m = a.exec(html || "")); ) candidates.push({ href: decodeEntities(m[1]), label: decodeEntities(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() });
  const lines = (text || "").split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/https?:\/\/[^\s<>"')\]]+/g)) {
      const context = [lines[i - 2], lines[i - 1], line.replace(m[0], "")].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
      candidates.push({ href: m[0], label: context });
    }
  });
  for (const c of candidates) {
    const u = unwrap(c.href);
    for (const p of PATTERNS) {
      const m = u.match(p.re);
      if (!m) continue;
      const url = p.canon(m);
      if (out.has(url)) {
        const prev = out.get(url)!;
        if (!prev.askingCents) prev.askingCents = priceIn(c.label);
        if (prev.title === subject && c.label.length > 6) prev.title = c.label.slice(0, 160);
        break;
      }
      const title = (c.label && c.label.length > 6 && !/^https?:/i.test(c.label) ? c.label : subject).replace(/\$\s?[\d,]+(\.\d{2})?/, "").replace(/[\s·•|–—-]+$/, "").trim().slice(0, 160) || "Forwarded listing";
      const vertical = p.vertical || (MAKES.test(`${c.label} ${subject}`) ? "car" : "goods");
      out.set(url, { url, title, askingCents: priceIn(c.label), vertical, listingId: m[m.length - 1] });
      break;
    }
    if (out.size >= 20) break;
  }
  return [...out.values()];
}
