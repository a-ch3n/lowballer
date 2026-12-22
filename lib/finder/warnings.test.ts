import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { warnings } from "./warnings.ts";

const ids = (d: Parameters<typeof warnings>[0]) => warnings(d).map((w) => w.id);
const clear = "Works perfectly, used for one season. Includes the charger and two batteries. Pickup in Austin, cash only.";

describe("warnings", () => {
  it("a clean, detailed listing has none", () => {
    assert.deepEqual(ids({ title: "Office chair", description: clear, askingCents: 5000, resaleCents: 8000 }), []);
  });
  it("flags a price far below comps", () => {
    assert.ok(ids({ title: "Chair", description: clear, askingCents: 3000, resaleCents: 10000 }).includes("far_below"));
    assert.ok(!ids({ title: "Chair", description: clear, askingCents: 0, resaleCents: 10000 }).includes("far_below"));
  });
  it("flags deposits and shipping-only sellers", () => {
    assert.ok(ids({ title: "TV", description: `${clear} Send a $50 deposit to hold it for you.` }).includes("deposit"));
    assert.ok(ids({ title: "TV", description: `${clear} Shipping only, no local pickup.` }).includes("shipping_only"));
  });
  it("flags a vague description", () => {
    assert.ok(ids({ title: "Couch", description: "good couch" }).includes("vague"));
    assert.ok(ids({ title: "Couch", description: "" }).includes("vague"));
  });
  it("flags a locked phone, not an unlocked one", () => {
    assert.ok(ids({ title: "iPhone 13 128GB", description: `${clear} iCloud locked, sold as is.` }).includes("locked_phone"));
    assert.ok(!ids({ title: "iPhone 13 128GB unlocked", description: clear }).includes("locked_phone"));
  });
  it("flags a missing title on vehicles", () => {
    assert.ok(ids({ title: "Honda dirt bike", description: `${clear} No title, bill of sale only.` }).includes("no_title"));
    assert.ok(ids({ title: "Utility trailer", description: clear }).includes("title_unknown"));
    assert.ok(!ids({ title: "Utility trailer", description: `${clear} Clean title in hand.` }).some((i) => i.includes("title")));
  });
  it("flags a missing serial on pricey electronics and tools", () => {
    assert.ok(ids({ title: "DeWalt drill kit", description: clear, askingCents: 25000 }).includes("no_serial"));
    assert.ok(!ids({ title: "DeWalt drill kit", description: `${clear} Serial number on request.`, askingCents: 25000 }).includes("no_serial"));
    assert.ok(!ids({ title: "DeWalt drill kit", description: clear, askingCents: 5000 }).includes("no_serial"));
  });
  it("copes with missing data", () => {
    assert.deepEqual(ids({}), ["vague"]);
  });
});
