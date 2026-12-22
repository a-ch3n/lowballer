"use client";

import { useEffect, useMemo, useState } from "react";

import { C, display, fmt, mono } from "@/lib/theme";

/* Deal Board: every saved deal, as a kanban by state or a table. The state
   machine lives on the server (lib/os/states.ts); moves are validated there.
   Nothing here contacts a seller, bids or buys — the user does that. */

const STATES = [
  ["watching", "Watching"],
  ["analyzed", "Analyzed"],
  ["offer_sent", "Offer sent"],
  ["negotiating", "Negotiating"],
  ["won", "Won"],
  ["acquired", "Acquired"],
  ["reconditioning", "Recon"],
  ["listed", "Listed"],
  ["sold", "Sold"],
  ["closed", "Closed"],
  ["lost", "Lost"],
];
const LABEL = Object.fromEntries(STATES);
const VERTICAL = { car: "Car", salvage: "Salvage", goods: "Item", realestate: "Property" };
const VERDICT = { good: C.green, fair: C.amber, bad: C.red };
const cents = (v) => (v == null ? "—" : fmt(v / 100));
const RISK = { high: C.red, medium: C.amber, low: C.sub };

/* Settings: home location (pickup distances), the private forwarding
   address for alert emails, and CSV import. */
function Settings({ onImported }) {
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
    onImported();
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

function openInAppraiser(resultId) {
  try { sessionStorage.setItem("lb_open_result", resultId); } catch {}
  window.location.href = "/";
}

function Score({ s }) {
  if (!s) return null;
  const color = VERDICT[s.verdict] || C.sub;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: mono, fontSize: 11.5, color }}>
      {s.dealScore != null && <b style={{ color: C.ink }}>{s.dealScore}</b>}
      {s.verdictLabel || (s.verdict ? s.verdict : "")}
    </span>
  );
}

function Card({ d, onMove, onDragStart }) {
  const s = d.score || {};
  return (
    <div className="card" draggable onDragStart={(e) => onDragStart(e, d)}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
        <a href={`/deals/${d.id}`} style={{ fontWeight: 650, fontSize: 13.5, lineHeight: 1.3, color: C.ink, textDecoration: "none" }}>{d.title}</a>
        <span className="chip">{VERTICAL[d.vertical] || d.vertical}</span>
      </div>
      <div style={{ display: "flex", gap: 12, marginTop: 8, fontFamily: mono, fontSize: 12, color: C.sub, flexWrap: "wrap" }}>
        <span>ask {cents(d.askingCents)}</span>
        {s.targetCents != null && <span style={{ color: C.accentText }}>offer {cents(s.targetCents)}</span>}
        {s.maxBidCents != null && <span style={{ color: C.accentText }}>max bid {cents(s.maxBidCents)}</span>}
        {d.distance && <span>{Math.round(d.distance.miles)} mi</span>}
        {d.risk && <span style={{ color: RISK[d.risk.level] }}>{d.risk.level} risk</span>}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 10, gap: 8 }}>
        {d.locked ? <span className="lock">Locked</span> : <Score s={s} />}
        <div style={{ display: "flex", gap: 6 }}>
          {d.resultId && <button className="mini" onClick={() => openInAppraiser(d.resultId)}>Open</button>}
          <select className="mini" value="" onChange={(e) => e.target.value && onMove(d, e.target.value)} aria-label="Move deal">
            <option value="">Move…</option>
            {(d.next || []).map((k) => <option key={k} value={k}>{LABEL[k]}</option>)}
          </select>
        </div>
      </div>
    </div>
  );
}

export default function Board() {
  const [me, setMe] = useState(null);
  const [deals, setDeals] = useState(null);
  const [view, setView] = useState("board");
  const [vertical, setVertical] = useState("all");
  const [notice, setNotice] = useState("");
  const [adding, setAdding] = useState(false);
  const [settings, setSettings] = useState(false);
  const [form, setForm] = useState({ title: "", vertical: "goods", url: "", asking: "" });
  const [dragOver, setDragOver] = useState(null);

  async function load() {
    const r = await fetch("/api/deals");
    if (r.status === 401) { setDeals([]); return; }
    const j = await r.json().catch(() => ({}));
    setDeals(j.deals || []);
  }

  useEffect(() => {
    (async () => {
      const m = await fetch("/api/me").then((r) => r.json()).catch(() => ({}));
      setMe(m);
      if (!m?.email) { setDeals([]); return; }
      // Claim this device's saved results once per account.
      try {
        const flag = `lb_claimed:${m.email}`;
        const saved = JSON.parse(localStorage.getItem("lb_deals") || "[]");
        const ids = saved.map((d) => d.id).filter(Boolean);
        if (ids.length && !localStorage.getItem(flag)) {
          await fetch("/api/deals/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ resultIds: ids }) });
          localStorage.setItem(flag, "1");
        }
      } catch {}
      load();
    })();
  }, []);

  async function move(d, to) {
    setNotice("");
    const prev = deals;
    setDeals((cur) => cur.map((x) => (x.id === d.id ? { ...x, state: to } : x)));
    const r = await fetch(`/api/deals/${d.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ state: to }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      setDeals(prev);
      setNotice(`Couldn't move “${d.title}”: ${j.error || "try again"}.`);
      return;
    }
    setDeals((cur) => cur.map((x) => (x.id === d.id ? { ...x, state: to, next: j.next || [] } : x)));
  }

  async function archive(d) {
    await fetch(`/api/deals/${d.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ archived: true }) });
    setDeals((cur) => cur.filter((x) => x.id !== d.id));
  }

  async function add(e) {
    e.preventDefault();
    const askingCents = form.asking ? Math.round(Number(String(form.asking).replace(/[^0-9.]/g, "")) * 100) : undefined;
    const r = await fetch("/api/deals", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: form.title, vertical: form.vertical, url: form.url || undefined, askingCents }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setNotice(j.detail || "Couldn't add that deal."); return; }
    setDeals((cur) => [j.deal, ...cur]);
    setForm({ title: "", vertical: form.vertical, url: "", asking: "" });
    setAdding(false);
  }

  const shown = useMemo(() => (deals || []).filter((d) => vertical === "all" || d.vertical === vertical), [deals, vertical]);
  const byState = useMemo(() => {
    const m = Object.fromEntries(STATES.map(([k]) => [k, []]));
    for (const d of shown) (m[d.state] ||= []).push(d);
    return m;
  }, [shown]);
  const totals = useMemo(() => {
    const open = shown.filter((d) => !["lost", "closed", "sold"].includes(d.state));
    return { open: open.length, asking: open.reduce((a, d) => a + (d.askingCents || 0), 0) };
  }, [shown]);

  const onDragStart = (e, d) => { e.dataTransfer.setData("text/plain", d.id); e.dataTransfer.effectAllowed = "move"; };
  const onDrop = (e, state) => {
    e.preventDefault();
    setDragOver(null);
    const d = deals.find((x) => x.id === e.dataTransfer.getData("text/plain"));
    if (d && d.state !== state) move(d, state);
  };

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.ink, fontFamily: "Inter, system-ui, sans-serif" }}>
      <style dangerouslySetInnerHTML={{ __html: `
        * { box-sizing: border-box; }
        body { margin: 0; background: ${C.bg}; }
        .top { position: sticky; top: 0; z-index: 5; background: ${C.bg}EE; backdrop-filter: blur(10px); border-bottom: 1px solid ${C.line}; }
        .top-in { max-width: 1400px; margin: 0 auto; padding: 12px 18px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
        .brand { display: flex; align-items: center; gap: 8px; color: ${C.ink}; text-decoration: none; font-family: ${display}; font-weight: 700; letter-spacing: -0.02em; }
        .seg { display: inline-flex; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 10px; padding: 3px; }
        .seg button { background: none; border: 0; color: ${C.sub}; font: inherit; font-size: 12.5px; font-weight: 600; padding: 6px 12px; border-radius: 7px; cursor: pointer; }
        .seg button.on { background: ${C.surface2}; color: ${C.ink}; }
        .btn { background: ${C.accent}; color: ${C.accentInk}; border: 0; border-radius: 10px; padding: 8px 14px; font: inherit; font-size: 13px; font-weight: 650; cursor: pointer; }
        .ghost { background: ${C.surface}; color: ${C.ink}; border: 1px solid ${C.line2}; }
        .cols { display: flex; gap: 12px; overflow-x: auto; padding: 16px 18px 28px; max-width: 1400px; margin: 0 auto; align-items: flex-start; }
        .col { flex: 0 0 260px; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 14px; padding: 10px; min-height: 140px; }
        .col.over { border-color: ${C.accent}; }
        .col h3 { margin: 2px 4px 10px; font-family: ${display}; font-size: 13px; font-weight: 650; display: flex; justify-content: space-between; color: ${C.ink}; }
        .col h3 span { font-family: ${mono}; color: ${C.sub}; font-weight: 500; }
        .card { background: ${C.surface2}; border: 1px solid ${C.line2}; border-radius: 12px; padding: 11px; margin-bottom: 8px; cursor: grab; }
        .chip { font-size: 10.5px; font-weight: 650; color: ${C.sub}; border: 1px solid ${C.line2}; border-radius: 999px; padding: 2px 7px; white-space: nowrap; }
        .lock { font-size: 11px; color: ${C.amber}; font-family: ${mono}; }
        .mini { background: ${C.surface}; color: ${C.ink}; border: 1px solid ${C.line2}; border-radius: 8px; padding: 4px 8px; font: inherit; font-size: 11.5px; cursor: pointer; }
        table { width: 100%; border-collapse: collapse; font-size: 13px; }
        th { text-align: left; color: ${C.sub}; font-weight: 600; font-size: 11.5px; padding: 10px; border-bottom: 1px solid ${C.line}; }
        td { padding: 10px; border-bottom: 1px solid ${C.line}; }
        input, select.field { background: ${C.surface2}; color: ${C.ink}; border: 1px solid ${C.line2}; border-radius: 10px; padding: 9px 11px; font: inherit; font-size: 13px; }
        a.link { color: ${C.accentText}; }
        .settings { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 14px; padding: 16px; }
        .settings h4 { margin: 0 0 4px; font-family: ${display}; font-size: 13.5px; }
        .settings p { margin: 0 0 8px; font-size: 12.5px; color: ${C.sub}; line-height: 1.45; }
        .settings code { display: block; font-family: ${mono}; font-size: 12px; background: ${C.surface2}; border: 1px solid ${C.line2}; border-radius: 8px; padding: 7px 9px; word-break: break-all; }
        .settings input, .settings textarea { background: ${C.surface2}; color: ${C.ink}; border: 1px solid ${C.line2}; border-radius: 8px; padding: 7px 9px; font: inherit; font-size: 12.5px; }
        .settings .mini { margin-top: 0; }
      ` }} />

      <header className="top">
        <div className="top-in">
          <a className="brand" href="/">
            <svg width="24" height="24" viewBox="0 0 32 32" aria-hidden="true">
              <rect x="0.5" y="0.5" width="31" height="31" rx="7" fill="#16181D" stroke={C.line2} />
              <path d="M9 5H23V15L16 27L9 15Z" fill="#2245C7" />
              <circle cx="16" cy="10" r="1.8" fill="#16181D" />
            </svg>
            <span>lowballer</span>
            <span style={{ color: C.sub, fontWeight: 500 }}>/ board</span>
          </a>
          {me?.email && (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
              <div className="seg">
                {["all", "car", "salvage", "goods"].map((v) => (
                  <button key={v} className={vertical === v ? "on" : ""} onClick={() => setVertical(v)}>{v === "all" ? "All" : VERTICAL[v]}</button>
                ))}
              </div>
              <div className="seg">
                <button className={view === "board" ? "on" : ""} onClick={() => setView("board")}>Board</button>
                <button className={view === "table" ? "on" : ""} onClick={() => setView("table")}>Table</button>
              </div>
              <button className="btn ghost" onClick={() => setSettings((v) => !v)}>Settings</button>
              <button className="btn" onClick={() => setAdding((a) => !a)}>Track a listing</button>
              <a className="btn ghost" href="/" style={{ textDecoration: "none" }}>New appraisal</a>
            </div>
          )}
        </div>
      </header>

      {me && !me.email && (
        <div style={{ maxWidth: 520, margin: "80px auto", padding: 24, textAlign: "center" }}>
          <h1 style={{ fontFamily: display, fontSize: 26, margin: "0 0 10px" }}>Your deals, in one place</h1>
          <p style={{ color: C.sub, lineHeight: 1.5 }}>Sign in to keep every appraisal as a deal and track it from first look to sold. Deals you've run on this device come with you.</p>
          <a className="btn" href="/?signin=1" style={{ display: "inline-block", marginTop: 12, textDecoration: "none" }}>Sign in</a>
        </div>
      )}

      {me?.email && (
        <>
          <div style={{ maxWidth: 1400, margin: "0 auto", padding: "14px 18px 0", display: "flex", gap: 18, flexWrap: "wrap", alignItems: "baseline" }}>
            <h1 style={{ fontFamily: display, fontSize: 22, margin: 0 }}>Deal board</h1>
            <span style={{ fontFamily: mono, fontSize: 12, color: C.sub }}>{totals.open} open · {cents(totals.asking)} total asking</span>
            {notice && <span style={{ fontSize: 12.5, color: C.amber }}>{notice}</span>}
          </div>

          {settings && (
            <div style={{ maxWidth: 1400, margin: "12px auto 0", padding: "0 18px" }}>
              <Settings onImported={load} />
            </div>
          )}

          {adding && (
            <form onSubmit={add} style={{ maxWidth: 1400, margin: "12px auto 0", padding: "0 18px", display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input required placeholder="What is it? e.g. 2015 Civic EX" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} style={{ flex: "2 1 220px" }} />
              <select className="field" value={form.vertical} onChange={(e) => setForm({ ...form, vertical: e.target.value })}>
                <option value="goods">Item</option>
                <option value="car">Car</option>
                <option value="salvage">Salvage</option>
              </select>
              <input placeholder="Listing link (optional)" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} style={{ flex: "2 1 220px" }} />
              <input placeholder="Asking $" inputMode="decimal" value={form.asking} onChange={(e) => setForm({ ...form, asking: e.target.value })} style={{ flex: "0 1 110px" }} />
              <button className="btn" type="submit">Add to Watching</button>
            </form>
          )}

          {deals === null ? (
            <p style={{ padding: 18, color: C.sub, fontFamily: mono, fontSize: 12 }}>Loading…</p>
          ) : !shown.length ? (
            <div style={{ maxWidth: 520, margin: "60px auto", textAlign: "center", color: C.sub, padding: 18 }}>
              <p>No deals yet. Every appraisal you run while signed in lands here, or track a listing you're watching.</p>
            </div>
          ) : view === "board" ? (
            <div className="cols">
              {STATES.map(([k, label]) => (
                <section
                  key={k}
                  className={`col ${dragOver === k ? "over" : ""}`}
                  onDragOver={(e) => { e.preventDefault(); setDragOver(k); }}
                  onDragLeave={() => setDragOver((v) => (v === k ? null : v))}
                  onDrop={(e) => onDrop(e, k)}
                >
                  <h3>{label} <span>{byState[k]?.length || 0}</span></h3>
                  {(byState[k] || []).map((d) => <Card key={d.id} d={d} onMove={move} onDragStart={onDragStart} />)}
                </section>
              ))}
            </div>
          ) : (
            <div style={{ maxWidth: 1400, margin: "0 auto", padding: "16px 18px", overflowX: "auto" }}>
              <table>
                <thead>
                  <tr><th>Deal</th><th>Type</th><th>State</th><th>Asking</th><th>Score</th><th>Your number</th><th>Updated</th><th /></tr>
                </thead>
                <tbody>
                  {shown.map((d) => {
                    const s = d.score || {};
                    const yours = s.targetCents ?? s.maxBidCents;
                    return (
                      <tr key={d.id}>
                        <td style={{ fontWeight: 600 }}>
                          <a href={`/deals/${d.id}`} style={{ color: C.ink, textDecoration: "none" }}>{d.title}</a>
                          {d.sourceUrl && <> · <a className="link" href={d.sourceUrl} target="_blank" rel="noopener noreferrer">listing</a></>}
                        </td>
                        <td>{VERTICAL[d.vertical] || d.vertical}</td>
                        <td>
                          <select className="mini" value={d.state} onChange={(e) => move(d, e.target.value)}>
                            {[d.state, ...(d.next || [])].map((k) => <option key={k} value={k}>{LABEL[k]}</option>)}
                          </select>
                        </td>
                        <td style={{ fontFamily: mono }}>{cents(d.askingCents)}</td>
                        <td>{d.locked ? <span className="lock">Locked</span> : <Score s={s} />}</td>
                        <td style={{ fontFamily: mono, color: C.accentText }}>{d.locked ? "—" : cents(yours)}</td>
                        <td style={{ color: C.sub, fontSize: 12 }}>{new Date(d.updatedAt).toLocaleDateString()}</td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {d.resultId && <button className="mini" onClick={() => openInAppraiser(d.resultId)}>Open</button>}{" "}
                          <button className="mini" onClick={() => archive(d)}>Archive</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
