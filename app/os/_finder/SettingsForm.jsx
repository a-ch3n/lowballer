"use client";

import { useEffect, useState } from "react";

import { CATEGORIES } from "@/lib/finder/settings";
import { C } from "@/lib/theme";

import { api, dollarsIn, toDollarField } from "./shared";

/* Finder settings: location, categories, max buy, minimums, fees, costs. */

const pctField = (r) => (r == null ? "" : String(+(r * 100).toFixed(2)));
const pctIn = (s) => (s === "" ? undefined : Number(s) / 100);

export function FinderSettingsForm() {
  const [f, setF] = useState(null);
  const [state, setState] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    api("/api/finder")
      .then((j) => {
        const s = j.settings;
        setF({
          locationText: s.locationText, marketplaceLocation: s.marketplaceLocation, zip: s.zip, radiusMiles: String(s.radiusMiles), categories: s.categories,
          maxBuy: toDollarField(s.maxBuyCents), minProfit: toDollarField(s.minProfitCents), minRoi: pctField(s.minRoi),
          feePct: pctField(s.feePct), feeFixed: toDollarField(s.feeFixedCents), shipping: toDollarField(s.shippingCents), travel: toDollarField(s.travelCents), repairs: toDollarField(s.repairsCents),
          activeDiscount: pctField(s.activeDiscount), openingPct: pctField(s.openingPct), lowballFloor: pctField(s.lowballFloor),
        });
      })
      .catch((e) => setErr(e.message));
  }, []);

  async function save(e) {
    e.preventDefault();
    setState("saving");
    setErr("");
    try {
      await api("/api/finder/settings", {
        method: "PUT",
        body: {
          locationText: f.locationText, marketplaceLocation: f.marketplaceLocation, zip: f.zip, radiusMiles: Number(f.radiusMiles), categories: f.categories,
          maxBuyCents: dollarsIn(f.maxBuy), minProfitCents: dollarsIn(f.minProfit) ?? 0, minRoi: pctIn(f.minRoi) ?? 0,
          feePct: pctIn(f.feePct) ?? 0, feeFixedCents: dollarsIn(f.feeFixed) ?? 0, shippingCents: dollarsIn(f.shipping) ?? 0, travelCents: dollarsIn(f.travel) ?? 0, repairsCents: dollarsIn(f.repairs) ?? 0,
          activeDiscount: pctIn(f.activeDiscount) ?? 0, openingPct: pctIn(f.openingPct), lowballFloor: pctIn(f.lowballFloor) ?? 0,
        },
      });
      setState("saved");
      setTimeout(() => setState(""), 2500);
    } catch (e2) {
      setErr(e2.message);
      setState("");
    }
  }

  if (err && !f) return <p role="alert" style={{ color: C.amber, fontSize: 13 }}>{err}</p>;
  if (!f) return <p className="muted" style={{ fontSize: 12.5 }}>Loading…</p>;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const box = { background: C.surface, border: `1px solid ${C.line}`, borderRadius: 14, padding: 16, display: "flex", flexDirection: "column", gap: 10 };
  const row = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 };
  return (
    <form onSubmit={save} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14, marginBottom: 18 }}>
      <div style={box}>
        <h4 style={{ margin: 0 }}>Where you hunt</h4>
        <div style={row}>
          <label className="fld"><span>City</span><input value={f.locationText} onChange={set("locationText")} placeholder="Austin, TX" /></label>
          <label className="fld"><span>ZIP</span><input value={f.zip} onChange={set("zip")} inputMode="numeric" /></label>
          <label className="fld"><span>Radius (miles)</span><input value={f.radiusMiles} onChange={set("radiusMiles")} inputMode="numeric" /></label>
        </div>
        <label className="fld">
          <span>Marketplace location for search links</span>
          <input value={f.marketplaceLocation} onChange={set("marketplaceLocation")} placeholder="austin  (or a number like 108424279189115)" />
          <em>Open Marketplace, pick your city, and copy the word or number after facebook.com/marketplace/ in the address bar. ZIP and radius can't be set by link — set them in Facebook's location picker.</em>
        </label>
        <div className="fld">
          <span>Categories you flip</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {CATEGORIES.map((c) => {
              const on = f.categories.includes(c.id);
              return (
                <button key={c.id} type="button" className={on ? "btn sm" : "btn ghost sm"} aria-pressed={on} onClick={() => setF({ ...f, categories: on ? f.categories.filter((x) => x !== c.id) : [...f.categories, c.id] })}>
                  {c.label}
                </button>
              );
            })}
          </div>
          <em>Used as the Finder's default filter. None selected = all.</em>
        </div>
      </div>
      <div style={box}>
        <h4 style={{ margin: 0 }}>What a deal has to clear</h4>
        <div style={row}>
          <label className="fld"><span>Max buy price $</span><input value={f.maxBuy} onChange={set("maxBuy")} inputMode="decimal" placeholder="no cap" /></label>
          <label className="fld"><span>Min profit $</span><input value={f.minProfit} onChange={set("minProfit")} inputMode="decimal" /></label>
          <label className="fld"><span>Min ROI %</span><input value={f.minRoi} onChange={set("minRoi")} inputMode="decimal" /></label>
        </div>
        <div style={row}>
          <label className="fld"><span>Selling fee %</span><input value={f.feePct} onChange={set("feePct")} inputMode="decimal" /></label>
          <label className="fld"><span>Fixed fee per sale $</span><input value={f.feeFixed} onChange={set("feeFixed")} inputMode="decimal" /></label>
        </div>
        <p className="muted" style={{ fontSize: 12, margin: 0 }}>Default 13.25% + $0.40 is eBay's most common final value fee. Use 0 for local cash sales.</p>
        <div style={row}>
          <label className="fld"><span>Shipping $</span><input value={f.shipping} onChange={set("shipping")} inputMode="decimal" /></label>
          <label className="fld"><span>Travel $</span><input value={f.travel} onChange={set("travel")} inputMode="decimal" /></label>
          <label className="fld"><span>Repairs $</span><input value={f.repairs} onChange={set("repairs")} inputMode="decimal" /></label>
        </div>
        <p className="muted" style={{ fontSize: 12, margin: 0 }}>Defaults for every listing; each listing can override them.</p>
        <div style={row}>
          <label className="fld"><span>eBay asking discount %</span><input value={f.activeDiscount} onChange={set("activeDiscount")} inputMode="decimal" /></label>
          <label className="fld"><span>Opening offer % of max</span><input value={f.openingPct} onChange={set("openingPct")} inputMode="decimal" /></label>
          <label className="fld"><span>Lowball floor % of asking</span><input value={f.lowballFloor} onChange={set("lowballFloor")} inputMode="decimal" /></label>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button className="btn" type="submit" disabled={state === "saving"}>{state === "saving" ? "Saving…" : "Save Finder settings"}</button>
          {state === "saved" && <span role="status" style={{ color: C.green, fontSize: 13 }}>Saved ✓</span>}
          {err && <span role="alert" style={{ color: C.amber, fontSize: 13 }}>{err}</span>}
        </div>
      </div>
    </form>
  );
}
