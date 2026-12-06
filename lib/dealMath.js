/* Deal math — the offer percentages, Copart fee tiers, rebuilt-title
   discount and hidden-damage buffer. Business logic, kept deterministic in
   plain JS (never asked of the AI). Shared by the web page (app/page.jsx)
   and the API, which returns it as `deal` so the mobile app never
   re-implements it. No server-only imports: this runs in the browser too. */

const fmt = (n) => (n == null || isNaN(n) ? "—" : "$" + Math.round(n).toLocaleString("en-US"));
const num = (v) => Number(v) || 0;

export const auctionFees = (bid) => {
  if (!bid) return 0;
  let pct;
  if (bid < 1000) pct = 0.19;
  else if (bid < 2500) pct = 0.14;
  else if (bid < 6000) pct = 0.11;
  else if (bid < 15000) pct = 0.09;
  else pct = 0.075;
  return bid * pct + 240;
};

/** The vehicle analysis → the `market` / `repairs` shapes the car math reads. */
export function marketRepairsFromVehicle(a) {
  return {
    market: {
      fair_low: a.market_value.low, fair_mid: a.market_value.mid, fair_high: a.market_value.high,
      dealer_retail: a.market_value.dealer_retail ?? a.market_value.high,
      comps: a.market_value.comps, notes: a.market_value.notes,
    },
    repairs: {
      items: a.repair_estimate.items.map((i) => {
        const parts = (i.parts_low + i.parts_high) / 2;
        const labor = (i.labor_low + i.labor_high) / 2;
        return { item: i.item, parts, labor, total: parts + labor, likely: i.likely === "typical" ? "typical" : "reported" };
      }),
      total_low: a.repair_estimate.total_low, total_high: a.repair_estimate.total_high, notes: a.repair_estimate.notes,
    },
  };
}

/** Car: market value less mid repairs, against asking. */
export function carDeal({ market, repairs, asking, seller }) {
  const repairMid = repairs ? (num(repairs.total_low) + num(repairs.total_high)) / 2 : 0;
  const baseValue = market
    ? seller === "dealer" ? Number(market.dealer_retail) || Number(market.fair_high) : Number(market.fair_mid)
    : null;
  const adjusted = baseValue != null ? baseValue - repairMid : null;
  const margin = adjusted != null ? adjusted - asking : null;
  const pct = adjusted ? margin / adjusted : null;
  let verdict = null;
  if (pct != null) {
    if (pct >= 0.08) verdict = { key: "good", label: "Good deal", note: "Priced meaningfully below adjusted market value." };
    else if (pct >= -0.05) verdict = { key: "fair", label: "Fair price", note: "Within normal range — negotiate on the flaws." };
    else verdict = { key: "bad", label: "Overpriced", note: "Asking exceeds adjusted value. Counter hard or walk." };
  }
  const offer = adjusted != null
    ? { open: Math.min(adjusted * 0.85, asking * 0.9), target: Math.min(adjusted * 0.93, asking), walk: Math.min(adjusted * 0.99, asking) }
    : null;
  return { repairMid, baseValue, adjusted, margin, pct, offer, verdict };
}

/** Any item: best resale channel after fees, against asking. */
export function itemDeal({ flip, asking }) {
  if (!flip) return { flipCalc: null, offer: null, verdict: null };
  const sold = num(flip.ebay_sold_mid);
  const ship = num(flip.ship_est);
  const ebayNet = sold * 0.865 - ship;
  const fbNet = Number(flip.fb_typical) || sold * 0.85;
  const bestNet = Math.max(ebayNet, fbNet);
  const bestChannel = ebayNet >= fbNet ? "eBay (shipped)" : "Facebook Marketplace (local)";
  const flipCalc = {
    ebayNet, fbNet, bestNet, bestChannel,
    profitAtAsking: bestNet - asking,
    roiAtAsking: asking ? (bestNet - asking) / asking : null,
  };
  const roi = flipCalc.roiAtAsking;
  const verdict =
    roi != null && roi >= 0.5 ? { key: "good", label: "Flip it", note: `Strong margin at asking via ${bestChannel}.` }
    : roi != null && roi >= 0.15 ? { key: "fair", label: "Thin flip", note: "Profitable only if you negotiate down or sell at the high end." }
    : { key: "bad", label: "Pass / lowball", note: "No real margin at asking. Only worth it well below ask." };
  const offer = { open: bestNet * 0.55, target: bestNet * 0.65, walk: bestNet * 0.75 };
  return { flipCalc, offer, verdict };
}

/** Copart / salvage: all-in cost vs rebuilt-title resale, and the max bid. */
export function salvageDeal({ salMarket, salRepairs, bid, towing }) {
  if (!salMarket || !salRepairs) return { salCalc: null, verdict: null };
  const resale = Number(salMarket.rebuilt_resale) || num(salMarket.clean_value) * 0.7;
  const repMid = (num(salRepairs.total_low) + num(salRepairs.total_high)) / 2;
  const buffer = repMid * 0.15;
  const fees = auctionFees(bid);
  const titleCosts = 350;
  const totalIn = bid + fees + towing + repMid + buffer + titleCosts;
  const profit = resale - totalIn;
  const targetProfit = Math.max(1500, resale * 0.15);
  const roomBeforeFees = resale - targetProfit - 240 - towing - repMid - buffer - titleCosts;
  const maxBid = Math.max(0, roomBeforeFees / 1.11);
  const salCalc = { resale, repMid, buffer, fees, titleCosts, totalIn, profit, roi: totalIn ? profit / totalIn : null, targetProfit, maxBid };
  const verdict =
    bid <= maxBid && profit >= targetProfit ? { key: "good", label: "Worth flipping", note: `Current bid is under your max bid of ${fmt(maxBid)}.` }
    : profit > 0 ? { key: "fair", label: "Thin flip", note: `Profit exists but below target. Don't bid past ${fmt(maxBid)}.` }
    : { key: "bad", label: "Walk away", note: "All-in cost exceeds realistic rebuilt-title resale at this bid." };
  return { salCalc, verdict };
}

/** For the API: the deal for a stored result and the form inputs it was run
 *  with. { offer, verdict, ...calc } — numbers only, the client formats them. */
export function computeDeal(mode, result, inputs = {}) {
  if (!result) return null;
  if (mode === "car") {
    const car = inputs.car || {};
    const { market, repairs } = marketRepairsFromVehicle(result);
    const d = carDeal({ market, repairs, asking: num(car.asking), seller: car.seller });
    return { offer: d.offer, verdict: d.verdict, asking: num(car.asking), repairMid: d.repairMid, baseValue: d.baseValue, adjusted: d.adjusted, margin: d.margin, pct: d.pct };
  }
  if (mode === "item") {
    const item = inputs.item || {};
    const d = itemDeal({ flip: result, asking: num(item.asking) });
    return { offer: d.offer, verdict: d.verdict, asking: num(item.asking), flipCalc: d.flipCalc };
  }
  if (mode === "salvage") {
    const sal = inputs.sal || {};
    const { repairs, ...salMarket } = result;
    const d = salvageDeal({ salMarket, salRepairs: repairs || null, bid: num(sal.bid), towing: num(sal.towing) });
    return { offer: null, verdict: d.verdict, asking: num(sal.bid), salCalc: d.salCalc };
  }
  return null;
}
