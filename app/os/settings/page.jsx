"use client";

import { useEffect, useState } from "react";

import { C, display, mono } from "@/lib/theme";

import { FinderSettingsForm } from "../_finder/SettingsForm";

/* Settings: home location (pickup distances), the private forwarding
   address for alert emails, and CSV import. */
function Settings() {
  const [s, setS] = useState(null);
  const [home, setHome] = useState("");
  const [note, setNote] = useState("");
  const [csv, setCsv] = useState("");
  useEffect(() => {
    fetch("/api/settings").then((r) => r.json()).then((j) => { setS(j); setHome(j.home?.text || ""); }).catch(() => {});
  }, []);
  async function patch(body) {
    const r = await fetch("/api/settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) setS(j);
    return j;
  }
  async function importCsv(text) {
    setNote("Importing…");
    const r = await fetch("/api/intake/csv", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ csv: text }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setNote(j.detail || "Import failed."); return; }
    setNote(`Added ${j.created} to Watching${j.duplicates ? ` · ${j.duplicates} already tracked` : ""}${j.skipped?.length ? ` · skipped rows ${j.skipped.slice(0, 5).join(", ")}` : ""}${j.truncated ? " · only the first 200 rows" : ""}.`);
    setCsv("");
  }
  if (!s) return null;
  return (
    <div className="settings">
      <div>
        <h4>Home location</h4>
        <p>Pickup distances and drive times are measured from here.{!s.sources?.maps && " (Maps aren't connected on this server yet.)"}</p>
        <div style={{ display: "flex", gap: 6 }}>
          <input placeholder="City or ZIP" value={home} onChange={(e) => setHome(e.target.value)} style={{ flex: 1 }} />
          <button className="mini" onClick={async () => { const j = await patch({ homeText: home }); setNote(j.home?.located ? "Home saved." : home ? "Saved, but it couldn't be located on a map." : "Cleared."); }}>Save</button>
        </div>
      </div>
      <div>
        <h4>Forward alert emails</h4>
        {!s.inbound?.enabled ? (
          <p>Email intake isn't set up on this server yet.</p>
        ) : s.inbound.address ? (
          <>
            <p>Forward Facebook, Craigslist, OfferUp, eBay, Copart or IAAI alert emails here (or set a filter to auto-forward). Listings in them land in Watching.</p>
            <code>{s.inbound.address}</code>
            <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
              <button className="mini" onClick={() => navigator.clipboard?.writeText(s.inbound.address)}>Copy</button>
              <button className="mini" onClick={() => patch({ inbound: "rotate" })}>New address</button>
              <button className="mini" onClick={() => patch({ inbound: "off" })}>Turn off</button>
            </div>
          </>
        ) : (
          <>
            <p>Get a private address to forward listing alerts to.</p>
            <button className="mini" onClick={() => patch({ inbound: "create" })}>Create my address</button>
          </>
        )}
      </div>
      <div>
        <h4>Import a CSV</h4>
        <p>Columns: title, url, asking, type (car / salvage / item), location, vin. A list of links works too.</p>
        <input type="file" accept=".csv,text/csv,text/plain" onChange={async (e) => { const f = e.target.files?.[0]; if (f) importCsv(await f.text()); e.target.value = ""; }} style={{ fontSize: 12 }} />
        <textarea placeholder="…or paste rows / links here" value={csv} onChange={(e) => setCsv(e.target.value)} rows={3} style={{ width: "100%", marginTop: 6 }} />
        <button className="mini" disabled={!csv.trim()} onClick={() => importCsv(csv)}>Import</button>
      </div>
      {note && <div style={{ gridColumn: "1 / -1", fontSize: 12.5, color: C.accentText }}>{note}</div>}
    </div>
  );
}

export default function SettingsPage() {
  return (
    <div className="os-page">
      <style dangerouslySetInnerHTML={{ __html: `
        .settings { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 14px; padding: 16px; }
        .settings h4 { margin: 0 0 4px; font-family: ${display}; font-size: 13.5px; }
        .settings p { margin: 0 0 8px; font-size: 12.5px; color: ${C.sub}; line-height: 1.45; }
        .settings code { display: block; font-family: ${mono}; font-size: 12px; background: ${C.surface2}; border: 1px solid ${C.line2}; border-radius: 8px; padding: 7px 9px; word-break: break-all; }
        .settings input, .settings textarea { font-size: 12.5px; }
      ` }} />
      <div className="os-head">
        <div>
          <h1>Settings</h1>
          <p>Finder thresholds and costs, where you pick up from, where alerts come in, and bulk import.</p>
        </div>
      </div>
      <h2 style={{ fontFamily: display, fontSize: 16, margin: "0 0 10px" }}>Finder</h2>
      <FinderSettingsForm />
      <h2 style={{ fontFamily: display, fontSize: 16, margin: "0 0 10px" }}>Deals &amp; intake</h2>
      <Settings />
    </div>
  );
}
