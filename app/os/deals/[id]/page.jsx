"use client";

import { useEffect, useMemo, useState } from "react";

import { computeFlip } from "@/lib/os/flip";
import { C, display, fmt, mono } from "@/lib/theme";

import { CHANNEL_LIST, MoveDialog, needsMoney, signed, toCents, useMe } from "../../ui";

const isFb = (u) => /(?:^|[\s/.])(?:facebook\.com|fb\.com|fb\.me)\//i.test(u || "");
const INVENTORY = ["acquired", "reconditioning", "listed"];
const RECON_PRESETS = {
  car: ["Oil & filter change", "Fix check-engine codes", "Tires / alignment", "Interior detail", "Exterior detail & buff", "Smog / safety inspection", "Title & registration", "Listing photos"],
  salvage: ["Tow home", "Parts ordered", "Body & paint", "Airbag / SRS", "Alignment", "Rebuilt-title inspection", "Listing photos"],
  goods: ["Test it works", "Clean", "Replace missing parts", "Measure & weigh", "Listing photos", "Write listing"],
  realestate: ["Inspection", "Rehab scope", "Permits", "Contractor bids", "Listing photos"],
};

function MoneyPanel({ deal, money, flip, onChanged }) {
  const [form, setForm] = useState({ kind: "parts", amount: "", note: "", date: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const t = money.totals;
  const kindLabel = Object.fromEntries(money.kinds.map((k) => [k.id, k.label]));
  const income = (k) => k === "sale" || k === "refund";

  async function add(e) {
    e.preventDefault();
    setErr("");
    const amountCents = toCents(form.amount);
    if (!amountCents) { setErr("Enter an amount."); return; }
    setBusy(true);
    const r = await fetch(`/api/deals/${deal.id}/ledger`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: form.kind, amountCents, note: form.note, occurredAt: form.date || undefined }),
    });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(j.detail || "Couldn't add that."); return; }
    setForm({ ...form, amount: "", note: "" });
    onChanged();
  }
  async function del(id) {
    await fetch(`/api/deals/${deal.id}/ledger?entry=${encodeURIComponent(id)}`, { method: "DELETE" });
    onChanged();
  }

  const planned = flip?.result;
  return (
    <section className="panel" id="money">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, marginBottom: 12 }}>
        <h2>Money</h2>
        <span className="muted" style={{ fontSize: 12 }}>{money.acquiredAt ? `bought ${when(money.acquiredAt)}` : ""}{money.soldAt ? ` · sold ${when(money.soldAt)}` : ""}</span>
      </div>
      <div className="result" style={{ marginTop: 0 }}>
        <div><span>In it (cost)</span><b>{cents(t.costBasis)}</b></div>
        <div><span>Sold for</span><b>{t.revenue ? cents(t.revenue) : "—"}</b></div>
        <div><span>Selling costs</span><b>{cents(t.selling)}</b></div>
        <div><span>{t.revenue ? "Profit" : "Profit so far"}</span><b style={{ color: t.profit < 0 ? C.red : t.revenue ? C.green : C.ink }}>{signed(t.profit)}</b></div>
        {t.roi != null && <div><span>ROI</span><b>{Math.round(t.roi * 100)}%</b></div>}
      </div>
      {planned && flip.saved && (
        <p className="muted" style={{ fontSize: 12.5, margin: "10px 0 0" }}>
          Plan (flip calculator): {cents(planned.totalIn)} in, {signed(planned.profit)} profit.{" "}
          {t.costBasis > planned.totalIn ? <span style={{ color: C.amber }}>Costs are {cents(t.costBasis - planned.totalIn)} over plan.</span> : t.costBasis > 0 ? "Costs are within plan." : ""}
        </p>
      )}
      <table style={{ marginTop: 12 }}>
        <tbody>
          {!money.entries.length && <tr><td className="muted" style={{ fontSize: 12.5 }}>Nothing logged yet. Add what you paid, parts, labor, fees — and the sale when it sells.</td></tr>}
          {money.entries.map((e) => (
            <tr key={e.id}>
              <td className="muted" style={{ whiteSpace: "nowrap", fontFamily: mono, fontSize: 12 }}>{when(e.occurredAt)}</td>
              <td>{kindLabel[e.kind] || e.kind}{e.note ? <span className="muted"> · {e.note}</span> : null}</td>
              <td style={{ textAlign: "right", fontFamily: mono, color: income(e.kind) ? C.green : C.ink, whiteSpace: "nowrap" }}>{income(e.kind) ? "+" : "−"}{cents(e.amountCents)}</td>
              <td style={{ width: 30 }}><button className="mini" onClick={() => del(e.id)} aria-label="Delete entry">×</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <form onSubmit={add} style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 12 }}>
        <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} style={{ flex: "1 1 150px" }}>
          {money.kinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>
        <input inputMode="decimal" placeholder="$" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} style={{ flex: "0 1 100px" }} />
        <input placeholder="Note (optional)" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} style={{ flex: "2 1 140px" }} />
        <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} style={{ flex: "0 1 140px" }} aria-label="Date" />
        <button className="btn sm" type="submit" disabled={busy}>Add</button>
      </form>
      {err && <p style={{ color: C.amber, fontSize: 12.5 }}>{err}</p>}
    </section>
  );
}

function ListingPanel({ deal, money, onSaved }) {
  const l = money.listing;
  const [price, setPrice] = useState(l.listPriceCents ? String(l.listPriceCents / 100) : "");
  const [channel, setChannel] = useState(l.listedOn || "");
  const dirty = (toCents(price) || null) !== (l.listPriceCents || null) || (channel || null) !== (l.listedOn || null);
  async function save() {
    await fetch(`/api/deals/${deal.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ listPriceCents: toCents(price), listedOn: channel || null }) });
    onSaved();
  }
  return (
    <section className="panel">
      <h2 style={{ marginBottom: 12 }}>Listing</h2>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <input inputMode="decimal" placeholder="List price $" value={price} onChange={(e) => setPrice(e.target.value)} style={{ flex: "1 1 110px" }} />
        <select value={channel} onChange={(e) => setChannel(e.target.value)} style={{ flex: "1 1 150px" }}>
          <option value="">Platform…</option>
          {CHANNEL_LIST.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <button className="btn ghost sm" onClick={save} disabled={!dirty}>Save</button>
      </div>
      {l.estimate ? (
        <p style={{ fontSize: 13, margin: "10px 0 0" }}>
          At {cents(l.listPriceCents)}: {cents(l.estimate.feeCents)} in fees, you'd clear <b style={{ fontFamily: mono, color: l.estimate.profitCents < 0 ? C.red : C.green }}>{signed(l.estimate.profitCents)}</b> over what's in it.
          {l.listedAt && <span className="muted"> Listed {when(l.listedAt)}.</span>}
        </p>
      ) : (
        <p className="muted" style={{ fontSize: 12.5, margin: "10px 0 0" }}>Set a list price and platform to see what you'd clear after fees.</p>
      )}
    </section>
  );
}

function ReconPanel({ deal, recon, onSaved }) {
  const [items, setItems] = useState(recon);
  const [text, setText] = useState("");
  async function save(next) {
    setItems(next);
    await fetch(`/api/deals/${deal.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ recon: next }) });
    onSaved?.();
  }
  const addItem = (t) => t.trim() && !items.some((i) => i.text === t.trim()) && save([...items, { id: Math.random().toString(36).slice(2, 10), text: t.trim(), done: false }]);
  const presets = (RECON_PRESETS[deal.vertical] || RECON_PRESETS.goods).filter((p) => !items.some((i) => i.text === p));
  const done = items.filter((i) => i.done).length;
  return (
    <section className="panel">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
        <h2>Recon checklist</h2>
        {items.length > 0 && <span className="muted" style={{ fontSize: 12, fontFamily: mono }}>{done}/{items.length} done</span>}
      </div>
      {items.map((it) => (
        <div key={it.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 0", borderBottom: `1px solid ${C.line}` }}>
          <input type="checkbox" checked={it.done} onChange={() => save(items.map((x) => (x.id === it.id ? { ...x, done: !x.done } : x)))} style={{ width: 16, height: 16, accentColor: C.accent }} />
          <span style={{ flex: 1, fontSize: 13, textDecoration: it.done ? "line-through" : "none", color: it.done ? C.sub : C.ink }}>{it.text}</span>
          <button className="mini" onClick={() => save(items.filter((x) => x.id !== it.id))} aria-label="Remove">×</button>
        </div>
      ))}
      <form onSubmit={(e) => { e.preventDefault(); addItem(text); setText(""); }} style={{ display: "flex", gap: 6, marginTop: 10 }}>
        <input placeholder="Add a step" value={text} onChange={(e) => setText(e.target.value)} style={{ flex: 1 }} />
        <button className="btn ghost sm" type="submit">Add</button>
      </form>
      {presets.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
          {presets.slice(0, 6).map((p) => <button key={p} className="mini" onClick={() => addItem(p)}>+ {p}</button>)}
        </div>
      )}
      <p className="muted" style={{ fontSize: 11.5, margin: "10px 0 0" }}>Log what each step costs under Money.</p>
    </section>
  );
}

function LinkPanel({ deal, linkScan, onLoaded }) {
  const [url, setUrl] = useState(deal.sourceUrl || "");
  const [useTitle, setUseTitle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const fb = isFb(url);
  async function go() {
    setBusy(true);
    setNote(null);
    let r, j;
    if (fb && linkScan === "on") {
      r = await fetch(`/api/deals/${deal.id}/scan`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url, title: useTitle }) });
      j = await r.json().catch(() => ({}));
      if (r.ok) setNote({ ok: true, text: `Loaded${j.listing?.price ? ` · ${fmt(j.listing.price)}` : ""}${j.listing?.location ? ` · ${j.listing.location}` : ""}${j.photos ? ` · ${j.photos} photos` : ""}${j.listing?.sold ? " · marked SOLD on Facebook" : j.listing?.pending ? " · pending on Facebook" : ""}.` });
      else setNote({ ok: false, text: r.status === 402 ? "Reading Marketplace links is a Pro feature." : j.detail || "Couldn't read that listing." });
    } else {
      r = await fetch(`/api/deals/${deal.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ sourceUrl: url }) });
      j = await r.json().catch(() => ({}));
      setNote(r.ok ? { ok: true, text: "Link saved." } : { ok: false, text: j.detail || "Couldn't save that link." });
    }
    setBusy(false);
    if (r.ok) onLoaded();
  }
  return (
    <section className="panel">
      <h2 style={{ marginBottom: 10 }}>Listing link</h2>
      <div style={{ display: "flex", gap: 6 }}>
        <input placeholder="Facebook Marketplace or any listing link" value={url} onChange={(e) => setUrl(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
        <button className="btn ghost sm" onClick={go} disabled={busy || !url.trim()}>{busy ? "Reading…" : fb && linkScan === "on" ? "Load details" : "Save"}</button>
      </div>
      {fb && linkScan === "on" && (
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, color: C.sub, marginTop: 8 }}>
          <input type="checkbox" checked={useTitle} onChange={(e) => setUseTitle(e.target.checked)} style={{ accentColor: C.accent }} /> Also use the listing's title
        </label>
      )}
      {fb && linkScan === "pro_only" && <p className="muted" style={{ fontSize: 12, margin: "8px 0 0" }}>Reading Marketplace links is a Pro feature — the link is saved as-is.</p>}
      {fb && linkScan === "on" && !note && <p className="muted" style={{ fontSize: 12, margin: "8px 0 0" }}>Fills in price, location, description and photos from the listing.</p>}
      {note && <p style={{ fontSize: 12.5, margin: "8px 0 0", color: note.ok ? C.green : C.amber }}>{note.text}</p>}
    </section>
  );
}

/* One deal: appraisal, risk & scam check, vehicle facts (NHTSA), pickup
   distance, live eBay listings, the flip calculator and the activity log.
   Every number says where it came from and when. Nothing here contacts a
   seller, bids or buys. */

const LABEL = {
  watching: "Watching", analyzed: "Analyzed", contacted: "Contacted", offer_sent: "Offer sent", negotiating: "Negotiating", won: "Won", lost: "Lost",
  acquired: "Acquired", reconditioning: "Reconditioning", listed: "Listed", sold: "Sold", closed: "Closed",
};
const VERTICAL = { car: "Car", salvage: "Salvage", goods: "Item", realestate: "Property" };
const SEV = { high: C.red, medium: C.amber, low: C.sub };
const cents = (v) => (v == null ? "—" : fmt(v / 100));
const when = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "");
const pct = (r) => (r == null ? "—" : `${Math.round(r * 100)}%`);

function Src({ s }) {
  if (!s) return null;
  const name = s.name || "";
  const at = s.fetchedAt || s.at;
  return (
    <span style={{ fontFamily: mono, fontSize: 11, color: C.sub }}>
      {s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer" style={{ color: C.sub }}>{name}</a> : name}
      {at ? ` · ${when(at)}` : ""}
    </span>
  );
}

function Panel({ title, right, children }) {
  return (
    <section className="panel">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, marginBottom: 12 }}>
        <h2>{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

// Money fields are edited in dollars, stored in cents.
function Money({ label, value, onChange, hint }) {
  return (
    <label className="fld">
      <span>{label}</span>
      <input inputMode="decimal" value={value == null ? "" : String(Math.round(value) / 100)} onChange={(e) => onChange(Math.round(Number(e.target.value.replace(/[^0-9.]/g, "")) * 100) || 0)} />
      {hint && <em>{hint}</em>}
    </label>
  );
}

function FlipCalc({ deal, flip, fees, onSaved }) {
  const [inp, setInp] = useState(flip.input);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(flip.saved);
  const r = useMemo(() => computeFlip(inp), [inp]);
  const set = (k) => (v) => { setInp((x) => ({ ...x, [k]: v })); setSaved(false); };
  const fee = fees.find((f) => f.id === inp.channel);
  const salvage = deal.vertical === "salvage";

  async function save() {
    setSaving(true);
    const res = await fetch(`/api/deals/${deal.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ flip: inp }) });
    setSaving(false);
    if (res.ok) { setSaved(true); onSaved?.(); }
  }

  return (
    <Panel title="Flip calculator" right={<button className="btn sm" onClick={save} disabled={saving || saved}>{saved ? "Saved" : saving ? "Saving…" : "Save"}</button>}>
      <div className="grid">
        <Money label={salvage ? "Winning bid" : "Purchase price"} value={inp.purchase} onChange={set("purchase")} />
        {salvage ? (
          <label className="fld">
            <span>Auction buyer fees</span>
            <select value={inp.buyerFees === "auto" ? "auto" : "manual"} onChange={(e) => set("buyerFees")(e.target.value === "auto" ? "auto" : 0)}>
              <option value="auto">Estimate (Copart-style tiers)</option>
              <option value="manual">Enter my own</option>
            </select>
            {inp.buyerFees !== "auto" && <input inputMode="decimal" value={String((inp.buyerFees || 0) / 100)} onChange={(e) => set("buyerFees")(Math.round(Number(e.target.value.replace(/[^0-9.]/g, "")) * 100) || 0)} />}
          </label>
        ) : (
          <label className="fld">
            <span>Sales tax on purchase</span>
            <input inputMode="decimal" value={inp.salesTaxPct ?? 0} onChange={(e) => set("salesTaxPct")(Number(e.target.value) || 0)} />
            <em>percent</em>
          </label>
        )}
        {(deal.vertical === "car" || salvage) && <Money label="Title / registration / inspection" value={inp.titleReg} onChange={set("titleReg")} />}
        <Money label="Parts" value={inp.parts} onChange={set("parts")} />
        <Money label="Labor" value={inp.labor} onChange={set("labor")} />
        <Money label={salvage ? "Towing / transport" : "Pickup / transport"} value={inp.transport} onChange={set("transport")} />
        <Money label="Holding cost per day" value={inp.holdingPerDay} onChange={set("holdingPerDay")} hint="insurance, storage, financing" />
        <label className="fld">
          <span>Days until sold</span>
          <input inputMode="numeric" value={inp.daysHeld ?? 0} onChange={(e) => set("daysHeld")(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
        </label>
        <Money label="Other" value={inp.other} onChange={set("other")} />
        <Money label="Sale price" value={inp.salePrice} onChange={set("salePrice")} />
        <label className="fld">
          <span>Sell on</span>
          <select value={inp.channel} onChange={(e) => set("channel")(e.target.value)}>
            {fees.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </label>
        {["ebay", "mercari", "fb_shipped"].includes(inp.channel) && <Money label="Shipping you pay" value={inp.shipping} onChange={set("shipping")} />}
      </div>

      <div className="result">
        <div><span>All-in cost</span><b>{cents(r.totalIn)}</b></div>
        <div><span>Selling fees</span><b>{cents(r.costs.sellFees)}</b></div>
        <div><span>Net from sale</span><b>{cents(r.net)}</b></div>
        <div><span>Profit</span><b style={{ color: r.profit >= 0 ? C.green : C.red }}>{r.profit < 0 ? "−" : ""}{cents(Math.abs(r.profit))}</b></div>
        <div><span>ROI</span><b>{pct(r.roi)}</b></div>
        <div><span>Per day held</span><b>{r.perDay == null ? "—" : cents(r.perDay)}</b></div>
      </div>
      <div style={{ fontSize: 12.5, color: C.sub, marginTop: 10 }}>
        Break-even purchase ≈ <b style={{ color: C.accentText, fontFamily: mono }}>{cents(r.breakEvenPurchase)}</b>
        {fee && (
          <>
            {" · "}{fee.label}: {fee.note}{" "}
            {fee.sources[0] && <a href={fee.sources[0]} target="_blank" rel="noopener noreferrer" style={{ color: C.sub }}>source</a>}, checked {when(fee.checked)}.
          </>
        )}
      </div>
      {inp.salePrice > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: "pointer", fontSize: 12.5, color: C.sub }}>Net at {cents(inp.salePrice)} on each platform</summary>
          <table style={{ marginTop: 8 }}>
            <tbody>
              {r.byChannel.sort((a, b) => b.net - a.net).map((c) => (
                <tr key={c.channel}><td>{c.label}</td><td style={{ fontFamily: mono, color: C.sub }}>fee {cents(c.fee)}</td><td style={{ fontFamily: mono }}>{cents(c.net)}</td></tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </Panel>
  );
}

export default function DealPage({ params }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [vin, setVin] = useState("");
  const [loc, setLoc] = useState("");
  const [moving, setMoving] = useState(null);
  const me = useMe();

  async function load() {
    const r = await fetch(`/api/deals/${params.id}`);
    if (r.status === 401) { window.location.href = "/?signin=1"; return null; }
    if (!r.ok) { setError("That deal doesn't exist or isn't yours."); return null; }
    const j = await r.json();
    setData(j);
    setVin(j.deal.vin || "");
    setLoc(j.deal.locationText || "");
    return j;
  }

  async function enrich() {
    setBusy("enrich");
    await fetch(`/api/deals/${params.id}/enrich`, { method: "POST" });
    await load();
    setBusy("");
  }

  useEffect(() => {
    (async () => {
      const j = await load();
      const stale = !j?.facts?.updatedAt || Date.now() - new Date(j.facts.updatedAt).getTime() > 24 * 60 * 60 * 1000;
      if (j && stale) enrich();
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function patch(body) {
    setError("");
    const r = await fetch(`/api/deals/${params.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setError(j.detail || j.error || "Couldn't save that."); return false; }
    return true;
  }

  async function runRisk() {
    setBusy("risk");
    setError("");
    const r = await fetch(`/api/deals/${params.id}/risk`, { method: "POST" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) setError(j.detail || "The check failed — try again.");
    await load();
    setBusy("");
  }

  function openResult(id) {
    try { sessionStorage.setItem("lb_open_result", id); } catch {}
    window.location.href = "/";
  }

  if (error && !data) return <Shell><p style={{ color: C.sub, padding: 24 }}>{error}</p></Shell>;
  if (!data) return <Shell><p style={{ color: C.sub, padding: 24, fontFamily: mono, fontSize: 12 }}>Loading…</p></Shell>;

  const { deal, appraisal, risk, facts, flip, fees, events, next, money, recon } = data;
  const inInventory = INVENTORY.includes(deal.state) || deal.state === "sold" || deal.state === "closed";
  const s = deal.score || {};
  const vehicle = deal.vertical === "car" || deal.vertical === "salvage";

  return (
    <Shell>
      <div className="wrap">
        <a href="/os/deals" style={{ color: C.sub, fontSize: 13, textDecoration: "none" }}>← Deals</a>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap", marginTop: 8 }}>
          <div>
            <h1>{deal.title}</h1>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginTop: 6, fontSize: 13, color: C.sub }}>
              <span className="chip">{VERTICAL[deal.vertical] || deal.vertical}</span>
              <span className="chip" style={{ color: C.accentText, borderColor: C.accent }}>{LABEL[deal.state]}</span>
              <span style={{ fontFamily: mono }}>ask {cents(deal.askingCents)}</span>
              {deal.sourceUrl && <a href={deal.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ color: C.accentText }}>listing ↗</a>}
              {deal.distance && <span>{deal.distance.miles} mi · {deal.distance.minutes} min drive</span>}
            </div>
          </div>
          {next.length > 0 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {next.map((k) => (
                <button key={k} className="btn ghost sm" onClick={async () => { if (needsMoney(k)) setMoving(k); else if (await patch({ state: k })) load(); }}>→ {LABEL[k]}</button>
              ))}
            </div>
          )}
        </div>
        {error && <p style={{ color: C.amber, fontSize: 13 }}>{error}</p>}

        <div className="cols2">
          <div>
            <Panel title="Appraisal">
              {!appraisal ? (
                <p className="muted">Not appraised yet. Run it from the appraiser — it lands back on this deal.</p>
              ) : appraisal.locked ? (
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                  <p className="muted" style={{ margin: 0 }}>
                    Locked{s.dealScore != null ? ` · deal score ${s.dealScore}` : ""}. Unlock it to see the offer, comps and repairs — and to use them below.
                  </p>
                  {appraisal.resultId && <button className="btn sm" onClick={() => openResult(appraisal.resultId)}>Open</button>}
                </div>
              ) : (
                <>
                  <div className="result" style={{ marginTop: 0 }}>
                    {s.dealScore != null && <div><span>Deal score</span><b>{s.dealScore}</b></div>}
                    {s.verdictLabel && <div><span>Verdict</span><b style={{ color: { good: C.green, fair: C.amber, bad: C.red }[s.verdict] || C.ink }}>{s.verdictLabel}</b></div>}
                    {s.targetCents != null && <div><span>Your offer</span><b style={{ color: C.accentText }}>{cents(s.targetCents)}</b></div>}
                    {s.walkCents != null && <div><span>Walk away at</span><b>{cents(s.walkCents)}</b></div>}
                    {s.maxBidCents != null && <div><span>Max bid</span><b style={{ color: C.accentText }}>{cents(s.maxBidCents)}</b></div>}
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 10 }}>
                    <span className="muted" style={{ fontSize: 12 }}>v{appraisal.version} · {when(appraisal.createdAt)} · {(appraisal.sources || []).length} web sources</span>
                    {appraisal.resultId && <button className="btn sm" onClick={() => openResult(appraisal.resultId)}>Full result</button>}
                  </div>
                </>
              )}
            </Panel>

            <Panel
              title="Risk & scam check"
              right={<button className="btn sm" onClick={runRisk} disabled={busy === "risk"}>{busy === "risk" ? "Checking…" : risk ? "Run again" : "Run check"}</button>}
            >
              {!risk ? (
                <p className="muted">Checks the seller's wording, the VIN, mileage, recalls, reused photos and — once unlocked — price vs market. Free.</p>
              ) : (
                <>
                  <div style={{ display: "flex", gap: 10, alignItems: "baseline", marginBottom: 10 }}>
                    <b style={{ fontFamily: display, fontSize: 20, color: SEV[risk.level] || C.ink }}>{risk.level === "high" ? "High risk" : risk.level === "medium" ? "Some risk" : "Low risk"}</b>
                    <span className="muted" style={{ fontSize: 12 }}>
                      {when(risk.at)} · checked {[risk.checked?.listingText && "listing text", risk.checked?.vin && "VIN", risk.checked?.market && "market price", risk.checked?.photos && `${risk.checked.photos} photos`, risk.checked?.ai && "AI read"].filter(Boolean).join(", ") || "basics"}
                    </span>
                  </div>
                  {!risk.signals.length && <p className="muted">Nothing flagged. That's not a guarantee — still see it in person and check the title.</p>}
                  {risk.signals.map((sig, i) => (
                    <div key={i} className="sig" style={{ borderLeftColor: SEV[sig.severity] }}>
                      <div style={{ fontWeight: 650, fontSize: 13.5 }}>{sig.title}</div>
                      {sig.quote && <div style={{ fontFamily: mono, fontSize: 12, color: C.ink, opacity: 0.85, margin: "4px 0" }}>“{sig.quote}”</div>}
                      <div className="muted" style={{ fontSize: 12.5 }}>{sig.detail}</div>
                      <Src s={sig.source} />
                    </div>
                  ))}
                  {!risk.checked?.market && appraisal && <p className="muted" style={{ fontSize: 12 }}>Price vs market is checked once the appraisal is unlocked.</p>}
                </>
              )}
            </Panel>

            {inInventory && <MoneyPanel deal={deal} money={money} flip={flip} onChanged={load} />}
            <FlipCalc deal={deal} flip={flip} fees={fees} onSaved={load} />
            {!inInventory && <MoneyPanel deal={deal} money={money} flip={flip} onChanged={load} />}
          </div>

          <div>
            {(INVENTORY.includes(deal.state) || money.listing.listPriceCents) && <ListingPanel key={`l${money.listing.listPriceCents}${money.listing.listedOn}`} deal={deal} money={money} onSaved={load} />}
            {(INVENTORY.includes(deal.state) || recon.length > 0) && <ReconPanel deal={deal} recon={recon} />}
            <LinkPanel key={deal.sourceUrl || "none"} deal={deal} linkScan={me?.linkScan} onLoaded={load} />
            {vehicle && (
              <Panel title="Vehicle facts" right={busy === "enrich" ? <span className="muted" style={{ fontSize: 12 }}>Updating…</span> : null}>
                <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
                  <input className="in" value={vin} onChange={(e) => setVin(e.target.value.toUpperCase())} placeholder="VIN" spellCheck={false} style={{ flex: 1, fontFamily: mono }} />
                  <button className="btn ghost sm" onClick={async () => { if (await patch({ vin })) enrich(); }} disabled={vin === (deal.vin || "")}>Save</button>
                </div>
                {facts.vin ? (
                  <div style={{ fontSize: 13, lineHeight: 1.6 }}>
                    <b>{[facts.vin.year, facts.vin.make, facts.vin.model, facts.vin.trim].filter(Boolean).join(" ")}</b>
                    <div className="muted">{[facts.vin.body, facts.vin.engine, facts.vin.drive, facts.vin.fuel].filter(Boolean).join(" · ")}</div>
                    {!facts.vin.checkDigitValid && <div style={{ color: C.amber }}>This VIN fails its check digit — mistyped or not real.</div>}
                    <Src s={facts.vin.source} />
                  </div>
                ) : (
                  <p className="muted" style={{ fontSize: 13 }}>Add the VIN to decode it and check it against the listing.</p>
                )}
                {facts.recalls && (
                  <div style={{ marginTop: 14 }}>
                    <div style={{ fontWeight: 650, fontSize: 13.5 }}>{facts.recalls.count} recall campaign{facts.recalls.count === 1 ? "" : "s"} for this model year</div>
                    {facts.recalls.items.slice(0, 6).map((r) => (
                      <div key={r.campaign} style={{ fontSize: 12.5, marginTop: 6 }}>
                        <span style={{ fontFamily: mono, color: C.sub }}>{r.campaign}</span> {r.component}{r.parkIt && <b style={{ color: C.red }}> · park it until fixed</b>}
                      </div>
                    ))}
                    <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>These are model-level campaigns; ask whether they were done on this car.</div>
                    <Src s={facts.recalls.source} />
                  </div>
                )}
                {facts.complaints && facts.complaints.count > 0 && (
                  <div style={{ marginTop: 14 }}>
                    <div style={{ fontWeight: 650, fontSize: 13.5 }}>{facts.complaints.count} owner complaints to NHTSA</div>
                    <div className="muted" style={{ fontSize: 12.5 }}>
                      Most about: {facts.complaints.topComponents.slice(0, 4).map((c) => `${c.component.toLowerCase()} (${c.count})`).join(", ")}
                      {facts.complaints.crashes ? ` · ${facts.complaints.crashes} involved a crash` : ""}
                    </div>
                    <Src s={facts.complaints.source} />
                  </div>
                )}
              </Panel>
            )}

            <Panel title="Pickup">
              <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
                <input className="in" value={loc} onChange={(e) => setLoc(e.target.value)} placeholder="Where the listing is (city, ZIP)" style={{ flex: 1 }} />
                <button className="btn ghost sm" onClick={async () => { if (await patch({ locationText: loc })) enrich(); }} disabled={loc === (deal.locationText || "")}>Save</button>
              </div>
              {facts.distance ? (
                <div style={{ fontSize: 13 }}>
                  <b style={{ fontFamily: mono }}>{facts.distance.miles} mi</b> · about {facts.distance.minutes} min each way from {facts.distance.from}
                  <div><Src s={facts.distance.source} /></div>
                </div>
              ) : (
                <p className="muted" style={{ fontSize: 13 }}>Set your home location on the board (Settings) to see drive distance and time.</p>
              )}
            </Panel>

            {deal.vertical === "goods" && (
              <Panel title="Listed on eBay right now">
                {facts.ebay ? (
                  <>
                    <div className="result" style={{ marginTop: 0 }}>
                      <div><span>Median ask</span><b>{cents(facts.ebay.medianCents)}</b></div>
                      <div><span>Range</span><b style={{ fontSize: 14 }}>{cents(facts.ebay.lowCents)}–{cents(facts.ebay.highCents)}</b></div>
                      <div><span>Listings</span><b>{facts.ebay.count}</b></div>
                    </div>
                    {facts.ebay.items.slice(0, 5).map((it) => (
                      <div key={it.url} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5, marginTop: 6 }}>
                        <a href={it.url} target="_blank" rel="noopener noreferrer" style={{ color: C.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.title}</a>
                        <span style={{ fontFamily: mono }}>{cents(it.priceCents)}</span>
                      </div>
                    ))}
                    <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>Asking prices of active listings, not sold prices.</div>
                    <Src s={facts.ebay.source} />
                  </>
                ) : (
                  <p className="muted" style={{ fontSize: 13 }}>Not available{busy === "enrich" ? " yet…" : " (eBay isn't connected on this server)."}</p>
                )}
              </Panel>
            )}

            <Panel title="Activity">
              {events.slice(0, 20).map((e, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5, padding: "5px 0", borderBottom: `1px solid ${C.line}` }}>
                  <span>
                    {e.type === "transition" ? `${LABEL[e.payload?.from] || e.payload?.from} → ${LABEL[e.payload?.to] || e.payload?.to}` : e.type.replace(/_/g, " ")}
                    <span className="muted">{e.actor !== "user" ? ` · ${e.actor}` : ""}</span>
                  </span>
                  <span className="muted" style={{ fontFamily: mono }}>{when(e.createdAt)}</span>
                </div>
              ))}
            </Panel>
          </div>
        </div>
      </div>
      {moving && <MoveDialog deal={{ ...deal, listPriceCents: money.listing.listPriceCents, listedOn: money.listing.listedOn }} to={moving} onCancel={() => setMoving(null)} onDone={() => { setMoving(null); load(); }} />}
    </Shell>
  );
}

function Shell({ children }) {
  return (
    <div>
      <style dangerouslySetInnerHTML={{ __html: `
        .wrap { max-width: 1180px; margin: 0 auto; padding: 22px 22px 48px; }
        h1 { font-family: ${display}; font-size: 26px; margin: 0; letter-spacing: -0.02em; }
        h2 { font-family: ${display}; font-size: 15px; margin: 0; }
        .cols2 { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 14px; margin-top: 18px; align-items: start; }
        @media (max-width: 1040px) { .cols2 { grid-template-columns: minmax(0, 1fr); } }
        .panel { background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 14px; padding: 16px; margin-bottom: 14px; }
        .muted { color: ${C.sub}; }
        .chip { font-size: 11px; font-weight: 650; border: 1px solid ${C.line2}; border-radius: 999px; padding: 2px 8px; }
        .btn { background: ${C.accent}; color: ${C.accentInk}; border: 0; border-radius: 10px; padding: 8px 14px; font: inherit; font-size: 13px; font-weight: 650; cursor: pointer; }
        .btn:disabled { opacity: .55; cursor: default; }
        .btn.sm { padding: 6px 11px; font-size: 12.5px; }
        .btn.ghost { background: ${C.surface2}; color: ${C.ink}; border: 1px solid ${C.line2}; }
        .in, .fld input, .fld select { background: ${C.surface2}; color: ${C.ink}; border: 1px solid ${C.line2}; border-radius: 10px; padding: 8px 10px; font: inherit; font-size: 13px; width: 100%; }
        .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; }
        .fld { display: flex; flex-direction: column; gap: 4px; }
        .fld span { font-size: 11.5px; color: ${C.sub}; font-weight: 600; }
        .fld em { font-size: 11px; color: ${C.sub}; font-style: normal; }
        .result { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 10px; margin-top: 14px; }
        .result div { background: ${C.surface2}; border: 1px solid ${C.line2}; border-radius: 10px; padding: 9px 10px; }
        .result span { display: block; font-size: 11px; color: ${C.sub}; margin-bottom: 3px; }
        .result b { font-family: ${mono}; font-size: 16px; }
        .sig { border-left: 3px solid ${C.line2}; padding: 6px 0 8px 10px; margin-bottom: 8px; }
        table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
        td { padding: 5px 6px; border-bottom: 1px solid ${C.line}; }
        a { color: ${C.accentText}; }
      ` }} />
      {children}
    </div>
  );
}
