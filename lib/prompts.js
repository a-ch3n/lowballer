/* Server-side prompt builders: listing extraction and the item / salvage
   research calls (the car analysis lives in lib/vehicleAnalysis.js). Same
   text the web page builds in the browser, so the mobile app sends listing
   fields, never prompts. */

const clamp = (v, n) => (v == null ? "" : String(v).trim().slice(0, n));
const digits = (v) => clamp(v, 12).replace(/[^0-9.]/g, "");

export const EXTRACT_SCHEMA = {
  car: `Respond ONLY with compact JSON, no markdown: {"year":string,"make":string,"model":string,"trim":string,"vin":string,"mileage":string,"asking":string,"location":string,"seller":"private"|"dealer","issues":string,"desc":string,"error":string}. "" for unknown. Only set "error" if listing details truly could not be obtained.`,
  item: `Respond ONLY with compact JSON, no markdown: {"name":string,"brand":string,"condition":string,"asking":string,"issues":string,"desc":string,"error":string}. "name"=specific product incl model number if visible. "" for unknown. Only set "error" if listing details truly could not be obtained.`,
  salvage: `Respond ONLY with compact JSON, no markdown: {"year":string,"make":string,"model":string,"trim":string,"mileage":string,"damage":string,"runs":string,"title":string,"bid":string,"desc":string,"error":string}. "" for unknown. Only set "error" if lot details truly could not be obtained.`,
};

/** Extraction message for screenshots / photos and/or listing text, or null
 *  when there's nothing to read. `images` are already validated. */
export function extractionContent({ mode, text = "", images = [] }) {
  const kind = mode === "salvage" ? "Copart/IAAI salvage auction lot" : mode === "car" ? "used-car listing" : "marketplace listing";
  const schema = EXTRACT_SCHEMA[mode];
  if (images.length > 0) {
    return [
      ...images.map((im) => ({ type: "image", source: { type: "base64", media_type: im.type, data: im.data } })),
      { type: "text", text: `These are screenshots and/or photos of a ${kind}.` + (text ? ` Listing text: "${text.slice(0, 1500)}"` : "") + ` Extract the details. ${schema}` },
    ];
  }
  if (text.trim()) return `Text of a ${kind}: "${text.slice(0, 1500)}". Extract the details. ${schema}`;
  return null;
}

/** Item fields from the client — clamped, and the required ones checked. */
export function parseItemListing(l) {
  const item = {
    name: clamp(l?.name, 160), brand: clamp(l?.brand, 80), condition: clamp(l?.condition, 40) || "used - good",
    asking: digits(l?.asking), issues: clamp(l?.issues, 400), desc: clamp(l?.desc, 1500),
  };
  if (!item.name) return { ok: false, error: "Enter what the item is" };
  if (!(Number(item.asking) > 0)) return { ok: false, error: "Enter a valid asking price" };
  return { ok: true, item };
}

export function parseSalvageListing(l) {
  const sal = {
    year: digits(l?.year), make: clamp(l?.make, 60), model: clamp(l?.model, 60), trim: clamp(l?.trim, 60),
    mileage: digits(l?.mileage), damage: clamp(l?.damage, 400), runs: clamp(l?.runs, 40) || "run and drive",
    title: clamp(l?.title, 40) || "salvage certificate", bid: digits(l?.bid), towing: digits(l?.towing) || "300",
    desc: clamp(l?.desc, 1500),
  };
  if (!sal.year || !sal.make || !sal.model) return { ok: false, error: "Year, make and model are required" };
  if (!(Number(sal.bid) > 0)) return { ok: false, error: "Enter the current or expected bid" };
  return { ok: true, sal };
}

const itemStr = (item) => `${item.brand} ${item.name}`.trim() + `, condition: ${item.condition}` + (item.issues ? `, issues: ${item.issues.slice(0, 200)}` : "");
const salStr = (sal) =>
  `${sal.year} ${sal.make} ${sal.model} ${sal.trim}`.trim() +
  (sal.mileage ? `, ${Number(sal.mileage).toLocaleString("en-US")} miles` : "") +
  `, ${sal.runs}, ${sal.title}` + (sal.damage ? `, damage: ${sal.damage.slice(0, 300)}` : "");

export function itemResearchPrompt(item) {
  return (
    `You are a resale pricing analyst. Item: ${itemStr(item)}.` +
    (item.desc ? ` Listing summary: "${item.desc.slice(0, 300)}"` : "") +
    ` Use web search to find: (1) eBay SOLD/completed prices for this exact item in this condition, (2) current eBay active prices, (3) typical Facebook Marketplace/OfferUp prices, (4) retail new price. Estimate typical shipping. Respond ONLY with compact JSON, no markdown: {"ebay_sold_low":number,"ebay_sold_mid":number,"ebay_sold_high":number,"ebay_active_avg":number,"fb_typical":number,"retail_new":number,"ship_est":number,"comps":[{"source":string,"desc":string,"price":number}],"notes":string}. USD, up to 5 comps, notes under 40 words.`
  );
}

export function salvageResearchPrompt(sal) {
  return (
    `You are a salvage-vehicle flip analyst and collision/salvage repair estimator for a budget-minded flipper. Lot: ${salStr(sal)}.` +
    (sal.desc ? ` Lot summary: "${sal.desc.slice(0, 300)}"` : "") +
    ` Use web search to find: (1) clean-title private-party value for this year/model/mileage, (2) realistic REBUILT-title resale value (typically 20-40% below clean — find actual rebuilt-title listings of this model if possible), (3) recent Copart/IAAI sold prices for similar damaged lots if findable, and (4) prices for the parts needed to make it road-worthy and sellable with a rebuilt title — USED/aftermarket (LKQ, car-part.com, eBay) where sensible, modest independent-shop or DIY labor, including likely hidden-damage items for this damage type. Respond ONLY with compact JSON, no markdown: {"clean_value":number,"rebuilt_resale":number,"salvage_comps_avg":number,"comps":[{"source":string,"desc":string,"price":number}],"notes":string,"repairs":{"items":[{"item":string,"parts":number,"labor":number,"total":number,"likely":"reported"|"typical"}],"total_low":number,"total_high":number,"notes":string}}. USD, up to 5 comps, max 6 repair items, each notes under 40 words.`
  );
}
