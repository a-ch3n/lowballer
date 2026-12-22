import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { pathTo, statusOf, TARGET_STATE } from "./status.ts";

describe("statuses", () => {
  it("map every deal state to a Finder status", () => {
    assert.equal(statusOf("watching"), "new");
    assert.equal(statusOf("analyzed"), "new");
    assert.equal(statusOf("negotiating"), "offer_sent");
    assert.equal(statusOf("reconditioning"), "bought");
    assert.equal(statusOf("closed"), "sold");
    assert.equal(statusOf("lost"), "passed");
    assert.equal(statusOf("something-unknown"), "new");
  });
  it("walk the state machine to a status", () => {
    assert.deepEqual(pathTo("watching", TARGET_STATE.contacted), ["contacted"]);
    assert.deepEqual(pathTo("watching", TARGET_STATE.bought), ["offer_sent", "won", "acquired"]);
    assert.deepEqual(pathTo("watching", TARGET_STATE.sold), ["offer_sent", "won", "acquired", "listed", "sold"]);
    assert.deepEqual(pathTo("lost", TARGET_STATE.new), ["watching"]);
    assert.deepEqual(pathTo("offer_sent", TARGET_STATE.offer_sent), []);
  });
  it("refuse impossible moves", () => {
    assert.equal(pathTo("sold", TARGET_STATE.new), null);
    assert.equal(pathTo("acquired", TARGET_STATE.passed), null);
  });
});
