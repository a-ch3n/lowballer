/* Scam and risk warnings for a pasted listing — pure rules over the text
   you pasted and the numbers we know. Shown separately from the deal label:
   a great price with a warning is still worth a careful look, not a buy. */

export type WarningLevel = "high" | "medium" | "low";
export type Warning = { id: string; level: WarningLevel; title: string; detail: string };

const PHONE = /\b(iphone|ipad|galaxy|pixel|android|smart ?phone|cell ?phone|apple watch|macbook|tablet)\b/i;
const LOCKED = /\b(icloud[- ]?lock(ed)?|activation lock(ed)?|carrier[- ]locked|locked to|network[- ]locked|blacklist(ed)?|bad (esn|imei)|fmi on|find my (iphone )?(is )?on|mdm|parts only|for parts|locked)\b/i;
const VEHICLE = /\b(car|truck|suv|sedan|motorcycle|dirt ?bike|atv|utv|scooter|moped|trailer|boat|jet ?ski|camper|rv)\b/i;
const NO_TITLE = /\b(no title|lost title|without (a )?title|title (is )?(pending|in the mail|coming)|bill of sale only|no paperwork)\b/i;
const SERIAL_GOODS = /\b(iphone|ipad|galaxy|pixel|macbook|laptop|computer|camera|lens|drone|console|playstation|ps5|xbox|switch|gpu|graphics card|monitor|tv|speaker|drill|saw|impact driver|generator|compressor|bike|bicycle|e-?bike|guitar|amp)\b/i;
const SERIAL_CATS = new Set(["electronics", "phones", "computers", "tools", "bikes", "instruments"]);

export function warnings(d: {
  title?: string | null;
  description?: string | null;
  category?: string | null;
  askingCents?: number | null;
  resaleCents?: number | null;
}): Warning[] {
  const title = d.title || "";
  const desc = d.description || "";
  const text = `${title}\n${desc}`;
  const out: Warning[] = [];
  const asking = typeof d.askingCents === "number" ? d.askingCents : null;
  const resale = typeof d.resaleCents === "number" ? d.resaleCents : null;

  if (asking !== null && asking > 0 && resale !== null && resale > 0 && asking < resale * 0.5) {
    out.push({
      id: "far_below",
      level: "high",
      title: `Price is ${Math.round((1 - asking / resale) * 100)}% below comps`,
      detail: "Far under market can be a steal — or stolen, fake, broken or a bait listing. Inspect it in person before paying.",
    });
  }
  if (/\b(deposit|hold (it|this|one) for (you|u)|to hold it|reserve (it|this)|pay (first|upfront|up front|in advance|before (pickup|delivery)))\b/i.test(text)) {
    out.push({ id: "deposit", level: "high", title: "Deposit requested", detail: "Never pay to hold an item you haven't seen. Deposits are the most common Marketplace scam." });
  }
  if (/\b(shipping only|ship only|only ship(ping)?|will only ship|no (local )?pick ?up|no meet ?ups?|can'?t meet|cannot meet|ships? from (out of state|overseas))\b/i.test(text)) {
    out.push({ id: "shipping_only", level: "medium", title: "Shipping only", detail: "A local seller who won't meet removes your chance to inspect. Use a platform with purchase protection or pass." });
  }
  const words = desc.trim().split(/\s+/).filter(Boolean).length;
  if (words < 8) {
    out.push({ id: "vague", level: "medium", title: "Vague description", detail: "Little or no description. Ask about condition, age, defects and why they're selling before you go." });
  }
  const phoneish = d.category === "phones" || PHONE.test(text);
  if (phoneish && LOCKED.test(text)) {
    out.push({ id: "locked_phone", level: "high", title: "Locked device", detail: "iCloud/activation-locked, carrier-locked or blacklisted devices often can't be used or resold. Check the IMEI and that Find My is off, in person." });
  }
  const vehicle = d.category === "vehicles" || VEHICLE.test(title);
  if (vehicle) {
    if (NO_TITLE.test(text)) out.push({ id: "no_title", level: "high", title: "No title", detail: "Without a clean title in the seller's name you may not be able to register or resell it — and it may be stolen." });
    else if (!/\btitle\b/i.test(desc)) out.push({ id: "title_unknown", level: "medium", title: "Title not mentioned", detail: "Ask whether they have a clean title in their name before you go." });
  }
  const serialish = (d.category != null && SERIAL_CATS.has(d.category)) || SERIAL_GOODS.test(text);
  const value = Math.max(asking ?? 0, resale ?? 0);
  if (!vehicle && serialish && value >= 20000 && !/\b(serial|s\/n|sn[:#]|imei)\b/i.test(text)) {
    out.push({ id: "no_serial", level: "low", title: "No serial number mentioned", detail: "Ask for the serial number (or IMEI) and check it isn't reported stolen before you pay." });
  }
  return out;
}
