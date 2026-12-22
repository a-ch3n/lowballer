import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ebaySoldSearchUrl, marketplaceSearchUrl } from "./marketplaceUrl.ts";

describe("marketplaceSearchUrl", () => {
  it("builds a keyword search with location and prices", () => {
    const b = marketplaceSearchUrl({ keyword: "dewalt drill", marketplaceLocation: "austin", minPriceCents: 2000, maxPriceCents: 15000 });
    const u = new URL(b.url);
    assert.equal(u.pathname, "/marketplace/austin/search/");
    assert.equal(u.searchParams.get("query"), "dewalt drill");
    assert.equal(u.searchParams.get("minPrice"), "20");
    assert.equal(u.searchParams.get("maxPrice"), "150");
    assert.deepEqual(b.notApplied, []);
  });
  it("uses a category path when there's no keyword", () => {
    assert.equal(new URL(marketplaceSearchUrl({ category: "electronics", marketplaceLocation: "austin" }).url).pathname, "/marketplace/austin/electronics/");
    assert.equal(new URL(marketplaceSearchUrl({ category: "electronics" }).url).pathname, "/marketplace/category/electronics/");
  });
  it("says which filters it couldn't set", () => {
    const b = marketplaceSearchUrl({ keyword: "bike", category: "bikes", zip: "78701", radiusMiles: 20 });
    const missing = b.notApplied.map((n) => n.filter);
    assert.deepEqual(missing.sort(), ["category", "location", "radius", "ZIP code"].sort());
  });
  it("never lets a location inject a path", () => {
    assert.equal(new URL(marketplaceSearchUrl({ keyword: "x", marketplaceLocation: "../../evil?x=1" }).url).pathname, "/marketplace/evilx1/search/");
  });
});

describe("ebaySoldSearchUrl", () => {
  it("opens sold + completed listings", () => {
    const u = new URL(ebaySoldSearchUrl("Dyson V11 Torque"));
    assert.equal(u.searchParams.get("_nkw"), "Dyson V11 Torque");
    assert.equal(u.searchParams.get("LH_Sold"), "1");
    assert.equal(u.searchParams.get("LH_Complete"), "1");
  });
});
