"use client";

import { useEffect, useMemo, useState } from "react";

import { C, mono } from "@/lib/theme";

import { cents, LABEL, MoveDialog, needsMoney, openInAppraiser, STATES, useMe, VERTICAL } from "../ui";

/* Deals: every saved deal, as a kanban by state or a table. The state
   machine lives on the server (lib/os/states.ts); moves are validated there.
   "Track a listing" reads a Facebook Marketplace link through the link scan
   (lib/os/linkScan.ts); other links are saved as-is. */

const VERDICT = { good: C.green, fair: C.amber, bad: C.red };
const RISK = { high: C.red, medium: C.amber, low: C.sub };
const isFb = (s) => /(?:^|[\s/.])(?:facebook\.com|fb\.com|fb\.me)\//i.test(s || "");

function Score({ s }) {
  if (!s) return null;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: mono, fontSize: 11.5, color: VERDICT[s.verdict] || C.sub }}>
      {s.dealScore != null && <b style={{ color: C.ink }}>{s.dealScore}</b>}
      {s.verdictLabel || s.verdict || ""}
    </span>
  );
}

function Card({ d, onMove, onDragStart }) {
  const s = d.score || {};
  return (
    <div className="card" draggable onDragStart={(e) => onDragStart(e, d)}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
        <a className="plain" href={`/os/deals/${d.id}`} style={{ fontWeight: 650, fontSize: 13.5, lineHeight: 1.3 }}>{d.title}</a>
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

export default function Deals() {
  const me = useMe();
  const [deals, setDeals] = useState(null);
  const [view, setView] = useState("board");
  const [vertical, setVertical] = useState("all");
  const [notice, setNotice] = useState("");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ title: "", vertical: "auto", url: "", asking: "" });
  const [addBusy, setAddBusy] = useState(false);
  const [dragOver, setDragOver] = useState(null);
  const [moving, setMoving] = useState(null); // { deal, to }

  const scanOn = me?.linkScan === "on";
  const fbLink = isFb(form.url);

  async function load() {
    const r = await fetch("/api/deals");
    const j = await r.json().catch(() => ({}));
    setDeals(j.deals || []);
  }
  useEffect(() => { load(); }, []);

  async function move(d, to) {
    if (needsMoney(to)) { setMoving({ deal: d, to }); return; }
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
    setAddBusy(true);
    setNotice("");
    const askingCents = form.asking ? Math.round(Number(String(form.asking).replace(/[^0-9.]/g, "")) * 100) : undefined;
    const r = await fetch("/api/deals", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: form.title, vertical: form.vertical === "auto" ? undefined : form.vertical, url: form.url || undefined, askingCents, scan: fbLink && scanOn }),
    });
    const j = await r.json().catch(() => ({}));
    setAddBusy(false);
    if (!r.ok) {
      setNotice(r.status === 402 ? "Reading Marketplace links is a Pro feature — add a title to save the link as-is." : j.detail || "Couldn't add that deal.");
      return;
    }
    setDeals((cur) => [j.deal, ...cur]);
    setForm({ title: "", vertical: form.vertical, url: "", asking: "" });
    setAdding(false);
    if (fbLink && scanOn) setNotice(`Loaded “${j.deal.title}” from Facebook${j.deal.askingCents ? ` · asking ${cents(j.deal.askingCents)}` : ""}.`);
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
    <div className="os-page" style={{ maxWidth: 1500 }}>
      <style dangerouslySetInnerHTML={{ __html: `
        .seg { display: inline-flex; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 10px; padding: 3px; }
        .seg button { background: none; border: 0; color: ${C.sub}; font: inherit; font-size: 12.5px; font-weight: 600; padding: 6px 11px; border-radius: 7px; cursor: pointer; }
        .seg button.on { background: ${C.surface2}; color: ${C.ink}; }
        .cols { display: flex; gap: 12px; overflow-x: auto; padding: 4px 0 24px; align-items: flex-start; }
        .col { flex: 0 0 256px; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 14px; padding: 10px; min-height: 140px; }
        .col.over { border-color: ${C.accent}; }
        .col h3 { margin: 2px 4px 10px; font-family: inherit; font-size: 13px; font-weight: 650; display: flex; justify-content: space-between; }
        .col h3 span { font-family: ${mono}; color: ${C.sub}; font-weight: 500; }
        .card { background: ${C.surface2}; border: 1px solid ${C.line2}; border-radius: 12px; padding: 11px; margin-bottom: 8px; cursor: grab; }
        .lock { font-size: 11px; color: ${C.amber}; font-family: ${mono}; }
      ` }} />
      <div className="os-head">
        <div>
          <h1>Deals</h1>
          <p style={{ fontFamily: mono }}>{totals.open} open · {cents(totals.asking)} total asking</p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <div className="seg">
            {["all", "car", "salvage", "goods"].map((v) => (
              <button key={v} className={vertical === v ? "on" : ""} onClick={() => setVertical(v)}>{v === "all" ? "All" : VERTICAL[v]}</button>
            ))}
          </div>
          <div className="seg">
            <button className={view === "board" ? "on" : ""} onClick={() => setView("board")}>Board</button>
            <button className={view === "table" ? "on" : ""} onClick={() => setView("table")}>Table</button>
          </div>
          <button className="btn" onClick={() => setAdding((a) => !a)}>Track a listing</button>
        </div>
      </div>
      {notice && <p style={{ fontSize: 12.5, color: C.amber, margin: "0 0 12px" }}>{notice}</p>}

      {adding && (
        <form onSubmit={add} className="panel" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input placeholder={scanOn ? "Paste a Facebook Marketplace link — or any listing link" : "Listing link (optional)"} value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} style={{ flex: "3 1 280px" }} autoFocus />
          <input required={!(fbLink && scanOn)} placeholder={fbLink && scanOn ? "Title (read from the listing)" : "What is it? e.g. 2015 Civic EX"} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} style={{ flex: "2 1 200px" }} />
          <select value={form.vertical} onChange={(e) => setForm({ ...form, vertical: e.target.value })}>
            <option value="auto">Type: auto</option>
            <option value="goods">Item</option>
            <option value="car">Car</option>
            <option value="salvage">Salvage</option>
          </select>
          {!(fbLink && scanOn) && <input placeholder="Asking $" inputMode="decimal" value={form.asking} onChange={(e) => setForm({ ...form, asking: e.target.value })} style={{ flex: "0 1 110px" }} />}
          <button className="btn" type="submit" disabled={addBusy}>{addBusy ? "Reading the listing…" : fbLink && scanOn ? "Load & track" : "Add to Watching"}</button>
          {fbLink && scanOn && <div className="muted" style={{ flexBasis: "100%", fontSize: 12 }}>Title, price, location, description and photos are read from the listing.</div>}
        </form>
      )}

      {deals === null ? (
        <p className="muted" style={{ fontFamily: mono, fontSize: 12 }}>Loading…</p>
      ) : !shown.length ? (
        <div className="muted" style={{ maxWidth: 520, margin: "60px auto", textAlign: "center" }}>
          <p>No deals yet. Every appraisal you run while signed in lands here — or track a listing you're watching.</p>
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
        <div className="panel" style={{ padding: 0, overflowX: "auto" }}>
          <table>
            <thead>
              <tr><th>Deal</th><th>Type</th><th>State</th><th className="num">Asking</th><th>Score</th><th className="num">Your number</th><th>Updated</th><th /></tr>
            </thead>
            <tbody>
              {shown.map((d) => {
                const s = d.score || {};
                const yours = s.targetCents ?? s.maxBidCents;
                return (
                  <tr key={d.id}>
                    <td style={{ fontWeight: 600 }}>
                      <a className="plain" href={`/os/deals/${d.id}`}>{d.title}</a>
                      {d.sourceUrl && <> · <a href={d.sourceUrl} target="_blank" rel="noopener noreferrer">listing</a></>}
                    </td>
                    <td>{VERTICAL[d.vertical] || d.vertical}</td>
                    <td>
                      <select className="mini" value={d.state} onChange={(e) => move(d, e.target.value)}>
                        {[d.state, ...(d.next || [])].map((k) => <option key={k} value={k}>{LABEL[k]}</option>)}
                      </select>
                    </td>
                    <td className="num">{cents(d.askingCents)}</td>
                    <td>{d.locked ? <span className="lock">Locked</span> : <Score s={s} />}</td>
                    <td className="num" style={{ color: C.accentText }}>{d.locked ? "—" : cents(yours)}</td>
                    <td className="muted" style={{ fontSize: 12 }}>{new Date(d.updatedAt).toLocaleDateString()}</td>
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

      {moving && (
        <MoveDialog
          deal={moving.deal}
          to={moving.to}
          onCancel={() => setMoving(null)}
          onDone={() => { setMoving(null); load(); }}
        />
      )}
    </div>
  );
}
