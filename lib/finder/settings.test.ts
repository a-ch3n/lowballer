import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { offerMessage } from "./message.ts";
import { cleanSettings, DEFAULT_SETTINGS } from "./settings.ts";

describe("cleanSettings", () => {
  it("falls back to defaults for missing or bad input", () => {
    assert.deepEqual(cleanSettings(null), DEFAULT_SETTINGS);
    assert.deepEqual(cleanSettings({ minProfitCents: "abc", feePct: -1 }), DEFAULT_SETTINGS);
  });
  it("keeps valid values and drops unknown categories", () => {
    const s = cleanSettings({ minProfitCents: "6000", minRoi: 0.5, categories: ["tools", "nope", "tools"], maxBuyCents: 30000 });
    assert.equal(s.minProfitCents, 6000);
    assert.equal(s.minRoi, 0.5);
    assert.deepEqual(s.categories, ["tools"]);
    assert.equal(s.maxBuyCents, 30000);
  });
  it("treats an empty or zero max buy price as no cap", () => {
    assert.equal(cleanSettings({ maxBuyCents: "" }).maxBuyCents, null);
    assert.equal(cleanSettings({ maxBuyCents: 0 }).maxBuyCents, null);
  });
});

describe("offerMessage", () => {
  it("names the opening offer", () => {
    const m = offerMessage({ title: "Dyson V11", openingCents: 9600 });
    assert.match(m, /Dyson V11/);
    assert.match(m, /\$96\b/);
  });
  it("asks about condition when there's no offer yet", () => {
    assert.doesNotMatch(offerMessage({ title: "Dyson V11", openingCents: null }), /\$/);
  });
});
