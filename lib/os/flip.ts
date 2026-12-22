import { auctionBuyerFeeCents, CHANNELS, isChannel, sellerFeeCents, type Channel } from "@/lib/sources/fees";

/* The flip calculator: everything it costs to buy, fix, hold and sell one
   deal, and what's left. Pure, deterministic, in cents. The same function
   serves the web, the app and (later) Books. */

export type FlipInput = {
  purchase: number;
  buyerFees?: number | "auto"; // "auto" = Copart-style buyer fee on the purchase (salvage)
  salesTaxPct?: number; // on the purchase
  titleReg?: number; // title, registration, inspection
  parts?: number;
  labor?: number;
  transport?: number; // pickup / towing
  holdingPerDay?: number; // insurance, storage, financing
  daysHeld?: number;
  other?: number;
  salePrice: number;
  channel?: Channel;
  shipping?: number; // label you pay when shipping the sale
};

const n = (v: unknown, max = 1e11) => {
  const x = Math.round(Number(v));
  return Number.isFinite(x) && x >= 0 ? Math.min(x, max) : 0;
};

export function cleanFlipInput(raw: any): FlipInput | null {
  if (!raw || typeof raw !== "object") return null;
  return {
    purchase: n(raw.purchase),
    buyerFees: raw.buyerFees === "auto" ? "auto" : n(raw.buyerFees),
    salesTaxPct: Math.min(20, Math.max(0, Number(raw.salesTaxPct) || 0)),
    titleReg: n(raw.titleReg),
    parts: n(raw.parts),
    labor: n(raw.labor),
    transport: n(raw.transport),
    holdingPerDay: n(raw.holdingPerDay),
    daysHeld: n(raw.daysHeld, 3650),
    other: n(raw.other),
    salePrice: n(raw.salePrice),
    channel: isChannel(raw.channel) ? raw.channel : "private_sale",
    shipping: n(raw.shipping),
  };
}

export function computeFlip(i: FlipInput) {
  const buyerFees = i.buyerFees === "auto" ? auctionBuyerFeeCents(i.purchase) : i.buyerFees || 0;
  const tax = Math.round((i.purchase * (i.salesTaxPct || 0)) / 100);
  const holding = (i.holdingPerDay || 0) * (i.daysHeld || 0);
  const channel = i.channel || "private_sale";
  const sellFees = sellerFeeCents(channel, i.salePrice, 0);
  const costs = {
    purchase: i.purchase,
    buyerFees,
    tax,
    titleReg: i.titleReg || 0,
    parts: i.parts || 0,
    labor: i.labor || 0,
    transport: i.transport || 0,
    holding,
    other: i.other || 0,
    sellFees,
    shipping: i.shipping || 0,
  };
  const totalIn = Object.values(costs).reduce((a, b) => a + b, 0) - sellFees - (i.shipping || 0);
  const net = i.salePrice - sellFees - (i.shipping || 0);
  const profit = net - totalIn;
  // Every channel at this sale price, so the user can see where it nets most.
  const byChannel = (Object.keys(CHANNELS) as Channel[])
    .filter((c) => c !== "private_sale")
    .map((c) => ({ channel: c, label: CHANNELS[c].label, fee: sellerFeeCents(c, i.salePrice, 0), net: i.salePrice - sellerFeeCents(c, i.salePrice, 0) }));
  return {
    costs,
    totalIn,
    net,
    profit,
    roi: totalIn > 0 ? profit / totalIn : null,
    perDay: i.daysHeld ? Math.round(profit / i.daysHeld) : null,
    // Roughly the most you could pay and still break even (fees that scale
    // with the purchase price make this approximate).
    breakEvenPurchase: Math.max(0, i.purchase + profit),
    byChannel,
  };
}

/** Sensible starting inputs for a deal, from its vertical and its latest
 *  unlocked analysis (`output` = the AI result, `offer` = lib/dealMath's
 *  numbers). The user edits from here. */
export function defaultFlip(vertical: string, score: any, askingCents: number | null, offer: any, output: any): FlipInput {
  const c = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v) * 100) : 0);
  const purchase = score?.targetCents ?? askingCents ?? 0;
  if (vertical === "salvage") {
    return {
      purchase: askingCents ?? 0, buyerFees: "auto", titleReg: 25000, parts: c(offer?.salCalc?.repMid), transport: 30000,
      salePrice: c(offer?.salCalc?.resale || output?.rebuilt_resale), channel: "private_sale", daysHeld: 45, holdingPerDay: 300,
    };
  }
  if (vertical === "car") {
    return {
      purchase, titleReg: 15000, parts: c(offer?.repairMid), salePrice: c(output?.market_value?.mid) || askingCents || 0,
      channel: "fb_local", daysHeld: 21, holdingPerDay: 200,
    };
  }
  return { purchase, salePrice: c(output?.ebay_sold_mid) || askingCents || 0, channel: "ebay", shipping: c(output?.ship_est), daysHeld: 14 };
}
