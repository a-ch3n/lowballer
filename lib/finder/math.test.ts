import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { evaluate, maxOffer, median, openingOffer, profitAt, resaleValue, roiAt, sellingFeeCents, type Comp } from "./math.ts";
import { DEFAULT_SETTINGS, type FinderSettings } from "./settings.ts";

// 10% fees, no other costs, $40 / 40% minimums.
const S: FinderSettings = { ...DEFAULT_SETTINGS, feePct: 0.1, feeFixedCents: 0, shippingCents: 0, travelCents: 0, repairsCents: 0 };
const manual = (...dollars: number[]): Comp[] => dollars.map((d, i) => ({ id: `m${i}`, priceCents: d * 100, source: "manual" }));
const active = (...dollars: number[]): Comp[] => dollars.map((d, i) => ({ id: `a${i}`, priceCents: d * 100, source: "ebay_active" }));

describe("median", () => {
  it("handles odd, even and empty lists", () => {
    assert.equal(median([300, 100, 200]), 200);
    assert.equal(median([100, 300]), 200);
    assert.equal(median([]), null);
  });
});

describe("resaleValue", () => {
  it("is null with no comps — never invented", () => {
    const r = resaleValue([], 0.15);
    assert.equal(r.valueCents, null);
    assert.equal(r.confidence, null);
    assert.equal(resaleValue(null, 0.15).valueCents, null);
  });
  it("ignores zero and invalid comp prices", () => {
    const r = resaleValue([{ id: "z", priceCents: 0, source: "manual" }, { id: "n", priceCents: Number.NaN, source: "manual" }], 0.15);
    assert.equal(r.valueCents, null);
    assert.equal(r.count, 0);
  });
  it("discounts eBay active asking prices", () => {
    assert.equal(resaleValue(active(200), 0.15).valueCents, 17000);
    assert.equal(resaleValue(manual(200), 0.15).valueCents, 20000);
  });
  it("rates confidence from count and spread", () => {
    assert.equal(resaleValue(manual(100, 105, 110, 95, 100), 0.15).confidence, "high");
    assert.equal(resaleValue(manual(50, 100, 200, 400, 800), 0.15).confidence, "medium"); // wide spread
    assert.equal(resaleValue(manual(100, 110, 120), 0.15).confidence, "medium");
    assert.equal(resaleValue(manual(100, 110), 0.15).confidence, "low");
    assert.equal(resaleValue(active(100, 110, 120), 0.15).confidence, "low");
    assert.equal(resaleValue(active(100, 101, 102, 103, 104), 0.15).confidence, "medium");
  });
});

describe("fees, profit and ROI", () => {
  it("charges fees on the resale price only", () => {
    assert.equal(sellingFeeCents(20000, { feePct: 0.1325, feeFixedCents: 40 }), 2690);
    assert.equal(sellingFeeCents(0, { feePct: 0.1325, feeFixedCents: 40 }), 0);
  });
  it("profit = resale − price − fees − shipping − travel − repairs", () => {
    const s = { ...S, shippingCents: 500, travelCents: 1000, repairsCents: 250 };
    assert.equal(profitAt(10000, 20000, null, s), 20000 - 10000 - 2000 - 1750);
  });
  it("per-deal costs override the defaults", () => {
    const s = { ...S, travelCents: 1000 };
    assert.equal(profitAt(10000, 20000, { travelCents: 0 }, s), 8000);
  });
  it("ROI is null when nothing is spent", () => {
    assert.equal(roiAt(0, 20000, null, S), null);
    assert.equal(roiAt(10000, 20000, null, S), 0.8);
  });
});

describe("maxOffer", () => {
  it("meets both minimums, in whole dollars", () => {
    // net $180: profit rule allows $140, ROI rule allows $128.57 → $128
    assert.equal(maxOffer(20000, null, S), 12800);
  });
  it("accounts for shipping and travel", () => {
    assert.equal(maxOffer(20000, { shippingCents: 500, travelCents: 1000 }, S), 11300);
  });
  it("is null when even $0 can't meet the minimum profit", () => {
    assert.equal(maxOffer(3000, null, S), null);
  });
  it("is null with no resale value", () => {
    assert.equal(maxOffer(null, null, S), null);
  });
  it("respects the max buy price", () => {
    assert.equal(maxOffer(20000, null, { ...S, maxBuyCents: 5000 }), 5000);
  });
  it("can be $0 for a free item that still clears the minimum", () => {
    assert.equal(maxOffer(4000, null, { ...S, feePct: 0 }), 0);
    assert.equal(maxOffer(4500, null, { ...S, feePct: 0 }), 500);
  });
});

describe("openingOffer", () => {
  it("is 75% of the max offer, never above asking", () => {
    assert.equal(openingOffer(12800, 20000, S), 9600);
    assert.equal(openingOffer(12800, 8000, S), 8000);
    assert.equal(openingOffer(12800, null, S), 9600);
    assert.equal(openingOffer(null, 8000, S), null);
  });
});

describe("evaluate → labels", () => {
  const comps = manual(200);
  it("great deal: meets both minimums at asking", () => {
    const e = evaluate({ askingCents: 10000, comps }, S);
    assert.equal(e.label, "great");
    assert.equal(e.profitAtAskingCents, 8000);
    assert.equal(e.headline.at, "asking");
  });
  it("lowball opportunity: misses at asking, max offer ≥ 60% of asking", () => {
    const e = evaluate({ askingCents: 15000, comps }, S);
    assert.equal(e.label, "lowball");
    assert.equal(e.maxOfferCents, 12800);
    assert.equal(e.openingOfferCents, 9600);
    assert.equal(e.headline.at, "max_offer");
    assert.equal(e.headline.profitCents, 5200);
  });
  it("pass: has a resale value but the max offer is too far below asking", () => {
    assert.equal(evaluate({ askingCents: 25000, comps }, S).label, "pass");
    assert.equal(evaluate({ askingCents: 1000, comps: manual(30) }, S).label, "pass");
  });
  it("needs pricing with no comps, even with an asking price", () => {
    const e = evaluate({ askingCents: 10000, comps: [] }, S);
    assert.equal(e.label, "needs_pricing");
    assert.equal(e.resale.valueCents, null);
    assert.equal(e.maxOfferCents, null);
    assert.equal(e.profitAtAskingCents, null);
  });
  it("needs an asking price when it's missing", () => {
    const e = evaluate({ askingCents: null, comps }, S);
    assert.equal(e.label, "no_asking");
    assert.equal(e.maxOfferCents, 12800);
  });
  it("a free listing ($0) that clears the minimum is a great deal", () => {
    const e = evaluate({ askingCents: 0, comps }, S);
    assert.equal(e.label, "great");
    assert.equal(e.roiAtAsking, null);
  });
  it("over the max buy price is never a great deal", () => {
    const e = evaluate({ askingCents: 6000, comps }, { ...S, maxBuyCents: 5000 });
    assert.equal(e.label, "lowball");
    assert.equal(e.maxOfferCents, 5000);
  });
});
