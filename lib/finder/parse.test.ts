import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { canonicalListingUrl, guessCategory, parsePasted, parsePrice } from "./parse.ts";

const FB_PASTE = `Marketplace
Herman Miller Aeron Chair Size B
$350
Listed 2 days ago in Austin, TX
Message
Details
Condition
Used - good
Description
Fully adjustable, lumbar pad included. Small scuff on the base. Pickup only.
Seller information
Jane D.`;

describe("parsePasted", () => {
  it("reads a copied Facebook listing", () => {
    const p = parsePasted(FB_PASTE);
    assert.equal(p.title, "Herman Miller Aeron Chair Size B");
    assert.equal(p.priceCents, 35000);
    assert.equal(p.location, "Austin, TX");
    assert.equal(p.condition, "Used - good");
    assert.equal(p.description, "Fully adjustable, lumbar pad included. Small scuff on the base. Pickup only.");
    assert.equal(p.category, "furniture");
  });
  it("handles free items, commas and cents", () => {
    assert.equal(parsePasted("Free couch\nFree\nCome get it").priceCents, 0);
    assert.equal(parsePrice("$1,250"), 125000);
    assert.equal(parsePrice("$19.99"), 1999);
    assert.equal(parsePrice("make an offer"), null);
  });
  it("copes with empty or minimal text", () => {
    const p = parsePasted("");
    assert.equal(p.title, "");
    assert.equal(p.priceCents, null);
    assert.equal(p.category, null);
    assert.equal(parsePasted("DeWalt 20V drill").title, "DeWalt 20V drill");
  });
  it("guesses categories", () => {
    assert.equal(guessCategory("iPhone 13 Pro"), "phones");
    assert.equal(guessCategory("Milwaukee impact driver"), "tools");
    assert.equal(guessCategory("random thing"), null);
  });
});

describe("canonicalListingUrl", () => {
  it("normalizes Facebook item links", () => {
    const want = "https://www.facebook.com/marketplace/item/123456789012345/";
    assert.equal(canonicalListingUrl("https://www.facebook.com/marketplace/item/123456789012345/?ref=search&tracking=abc"), want);
    assert.equal(canonicalListingUrl("https://m.facebook.com/marketplace/item/123456789012345"), want);
    assert.equal(canonicalListingUrl("Check out this listing https://facebook.com/marketplace/item/123456789012345/"), want);
  });
  it("strips query strings elsewhere and keeps share links as-is", () => {
    assert.equal(canonicalListingUrl("https://austin.craigslist.org/tls/d/drill/7712.html?lang=en#x"), "https://austin.craigslist.org/tls/d/drill/7712.html");
    assert.equal(canonicalListingUrl("https://www.facebook.com/share/1AbCdEf/"), "https://www.facebook.com/share/1AbCdEf");
  });
  it("rejects non-links", () => {
    assert.equal(canonicalListingUrl(""), null);
    assert.equal(canonicalListingUrl("javascript:alert(1)"), null);
    assert.equal(canonicalListingUrl("just some text"), null);
  });
});
