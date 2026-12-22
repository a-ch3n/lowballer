"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { marketplaceSearchUrl } from "@/lib/finder/marketplaceUrl";
import { CATEGORIES, categoryLabel } from "@/lib/finder/settings";
import { OPEN_STATUSES, STATUS_LABEL, STATUSES } from "@/lib/finder/status";
import { C, mono } from "@/lib/theme";

import { DealSheet, OfferSheet, StatusDialog } from "./DealSheet";
import { ImportSheet } from "./ImportSheet";
import { api, dollarsIn, FINDER_CSS, LabelChip, money, pct, signedMoney, Warnings } from "./shared";

/* The Finder: underpriced listings you've found, sorted into great deals
   and lowball opportunities. You find listings on Facebook yourself (saved
   searches open there in a new tab) and paste them in; nothing here loads
   Facebook pages or messages anyone. */

const CONF_SHORT = { high: "high", medium: "medium", low: "low" };
const byProfit = (a, b) => (b.eval.headline.profitCents ?? -Infinity) - (a.eval.headline.profitCents ?? -Infinity);

function Card({ d, onOpen, onOffer, onStatus }) {
  const ev = d.eval;
  const h = ev.headline;
  const flips = d.status === "bought" || d.status === "listed" || d.status === "sold";
  return (
    <article className={`fcard ${d.sample ? "sample" : ""}`}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        {d.sample && <span className="fsample" title="Sample data — not a real listing">SAMPLE</span>}
        <LabelChip label={ev.label} />
        {d.status !== "new" && <span className="chip">{STATUS_LABEL[d.status]}</span>}
      </div>
      <div>
        <h4><button onClick={() => onOpen(d.id)}>{d.title}</button></h4>
        <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>{categoryLabel(d.category)}{d.locationText ? ` · ${d.locationText}` : ""}</div>
      </div>
      <div className="fnums">
        <div><span>Asking</span><b>{money(d.askingCents)}</b></div>
        <div>
          <span>Resale</span>
          <b>{ev.resale.valueCents == null ? "—" : money(ev.resale.valueCents)}</b>
          <em>{ev.resale.count ? `${ev.resale.count} comp${ev.resale.count === 1 ? "" : "s"} · ${CONF_SHORT[ev.resale.confidence]}` : "needs pricing"}</em>
        </div>
        <div>
          <span>Profit</span>
          <b style={{ color: h.profitCents == null ? C.ink : h.profitCents < 0 ? C.red : C.ink }}>{signedMoney(h.profitCents)}</b>
          <em>{h.profitCents == null ? "" : h.at === "max_offer" ? "at max offer" : "at asking"}</em>
        </div>
        <div><span>ROI</span><b>{pct(h.roi)}</b></div>
        <div><span>Max offer</span><b style={{ color: C.accentText }}>{ev.resale.valueCents == null ? "—" : ev.maxOfferCents == null ? "none" : money(ev.maxOfferCents)}</b></div>
        <div><span>Open at</span><b style={{ color: C.accentText }}>{money(ev.openingOfferCents)}</b></div>
      </div>
      {flips && (
        <div style={{ fontSize: 12.5, fontFamily: mono, color: C.sub }}>
          bought {money(d.actual.buyCents)}
          {d.estimateAtBuy ? ` · est. ${signedMoney(d.estimateAtBuy.profitCents)}` : ""}
          {d.status === "sold" ? <> · actual <b style={{ color: (d.actual.profitCents ?? 0) < 0 ? C.red : C.green }}>{signedMoney(d.actual.profitCents)}</b></> : ""}
        </div>
      )}
      <Warnings list={d.warnings} compact />
      <div className="factions">
        {OPEN_STATUSES.includes(d.status) && (
          <button className="btn sm" onClick={() => (ev.resale.valueCents == null ? onOpen(d.id) : onOffer(d.id))}>{ev.resale.valueCents == null ? "Add comps" : "Copy offer"}</button>
        )}
        <button className="btn ghost sm" onClick={() => onOpen(d.id)}>Details</button>
        {d.sourceUrl ? (
          <a className="btn ghost sm" href={d.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>Listing ↗</a>
        ) : null}
        <select className="mini" value={d.status} onChange={(e) => onStatus(d, e.target.value)} aria-label={`Status of ${d.title}`} style={{ marginLeft: "auto" }}>
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
      </div>
    </article>
  );
}

function Section({ title, hint, deals, ...cardProps }) {
  if (!deals.length) return null;
  return (
    <>
      <div className="fsec"><h2>{title}</h2><span>{deals.length}{hint ? ` · ${hint}` : ""}</span></div>
      <div className="fgrid">{deals.map((d) => <Card key={d.id} d={d} {...cardProps} />)}</div>
    </>
  );
}

function SavedSearches({ searches, settings, onAdded, onDeleted }) {
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: "", keyword: "", category: "", min: "", max: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function add(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const r = await api("/api/finder/searches", {
        method: "POST",
        body: { name: f.name, keyword: f.keyword, category: f.category || null, minPriceCents: dollarsIn(f.min), maxPriceCents: dollarsIn(f.max) },
      });
      onAdded(r.search);
      setF({ name: "", keyword: "", category: "", min: "", max: "" });
      setAdding(false);
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0 }}>Saved searches</h2>
        <button className="btn ghost sm" onClick={() => setAdding((a) => !a)}>{adding ? "Close" : "+ New search"}</button>
      </div>
      <p className="muted" style={{ fontSize: 12.5, margin: "6px 0 12px" }}>
        Each opens the matching Marketplace search on facebook.com in a new tab. Find something good, copy it, and import it here.
        {!settings.marketplaceLocation && <> <a href="/os/settings">Set your Marketplace city</a> so searches open in the right place.</>}
      </p>
      {adding && (
        <form onSubmit={add} className="frow" style={{ marginBottom: 12, alignItems: "flex-end" }}>
          <label className="fld"><span>Keyword</span><input value={f.keyword} onChange={(e) => setF({ ...f, keyword: e.target.value })} placeholder="dewalt" autoFocus /></label>
          <label className="fld"><span>Category</span>
            <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
              <option value="">Any</option>
              {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
          <label className="fld" style={{ flex: "0 1 90px" }}><span>Min $</span><input inputMode="decimal" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} /></label>
          <label className="fld" style={{ flex: "0 1 90px" }}><span>Max $</span><input inputMode="decimal" value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} placeholder={settings.maxBuyCents ? String(settings.maxBuyCents / 100) : ""} /></label>
          <label className="fld"><span>Name (optional)</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <button className="btn sm" type="submit" disabled={busy || (!f.keyword.trim() && !f.category)} style={{ flex: "0 0 auto" }}>{busy ? "Saving…" : "Save"}</button>
          {err && <p role="alert" style={{ color: C.amber, fontSize: 12.5, flexBasis: "100%", margin: 0 }}>{err}</p>}
        </form>
      )}
      {!searches.length ? (
        <p className="muted" style={{ fontSize: 13, margin: 0 }}>No saved searches yet.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {searches.map((s) => {
            const b = marketplaceSearchUrl({ keyword: s.keyword, category: s.category, minPriceCents: s.minPriceCents, maxPriceCents: s.maxPriceCents, marketplaceLocation: s.marketplaceLocation, zip: s.zip, radiusMiles: s.radiusMiles });
            const bits = [s.keyword && `“${s.keyword}”`, s.category && categoryLabel(s.category), (s.minPriceCents || s.maxPriceCents) && `${s.minPriceCents ? money(s.minPriceCents) : "$0"}–${s.maxPriceCents ? money(s.maxPriceCents) : "any"}`, s.marketplaceLocation, s.radiusMiles && `${s.radiusMiles} mi`].filter(Boolean);
            return (
              <div key={s.id} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", background: C.surface2, border: `1px solid ${C.line2}`, borderRadius: 10, padding: "9px 10px" }}>
                <div style={{ flex: "1 1 200px", minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13.5 }}>{s.sample && <span className="fsample" style={{ marginRight: 6 }}>SAMPLE</span>}{s.name}</div>
                  <div className="muted" style={{ fontSize: 12 }}>{bits.join(" · ")}</div>
                  {b.notApplied.length > 0 && (
                    <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }} title={b.notApplied.map((n) => `${n.filter}: ${n.why}`).join("\n")}>
                      Not set by the link: {b.notApplied.map((n) => n.filter).join(", ")} — set {b.notApplied.length === 1 ? "it" : "them"} on Facebook.
                    </div>
                  )}
                </div>
                <a className="btn sm" href={b.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>Open in Marketplace ↗</a>
                <button className="mini" onClick={async () => { try { await api(`/api/finder/searches/${s.id}`, { method: "DELETE" }); onDeleted(s.id); } catch {} }} aria-label={`Delete ${s.name}`}>✕</button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default function FinderHome() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState(null);
  const [open, setOpen] = useState(null); // deal id
  const [offerFor, setOfferFor] = useState(null);
  const [importing, setImporting] = useState(false);
  const [moving, setMoving] = useState(null); // { deal, status }
  const [f, setF] = useState({ category: "all", maxPrice: "", minProfit: "", minRoi: "", status: "all" });

  const load = useCallback(async () => {
    try {
      const j = await api("/api/finder");
      setData(j);
      setError("");
      setF((cur) => (cur.category === "all" && j.settings.categories.length && !cur.touched ? { ...cur, category: "mine" } : cur));
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const applyDeal = (deal) => {
    setData((cur) => {
      if (!cur) return cur;
      const exists = cur.deals.some((x) => x.id === deal.id);
      const deals = deal.archived ? cur.deals.filter((x) => x.id !== deal.id) : exists ? cur.deals.map((x) => (x.id === deal.id ? deal : x)) : [deal, ...cur.deals];
      return { ...cur, deals };
    });
    load(); // refresh the summary
  };

  async function quickStatus(d, status) {
    if (status === d.status) return;
    if (status === "bought" || status === "sold" || status === "listed") { setMoving({ deal: d, status }); return; }
    try {
      const r = await api(`/api/finder/listings/${d.id}/status`, { method: "POST", body: { status } });
      applyDeal(r.deal);
    } catch (e) {
      setNotice({ bad: true, text: e.message });
    }
  }

  async function sample(load_) {
    setBusy("sample");
    setNotice(null);
    try {
      await api("/api/finder/sample", { method: load_ ? "POST" : "DELETE" });
      await load();
      setNotice({ text: load_ ? "Sample listings loaded — they're marked SAMPLE." : "Sample data removed." });
    } catch (e) {
      setNotice({ bad: true, text: e.message });
    } finally {
      setBusy("");
    }
  }

  const s = data?.settings;
  const shown = useMemo(() => {
    if (!data) return [];
    const maxP = dollarsIn(f.maxPrice);
    const minProfit = f.minProfit === "" ? null : Number(f.minProfit) * 100;
    const minRoi = f.minRoi === "" ? null : Number(f.minRoi) / 100;
    return data.deals.filter((d) => {
      if (f.category === "mine") { if (s.categories.length && !s.categories.includes(d.category)) return false; }
      else if (f.category !== "all" && d.category !== f.category) return false;
      if (maxP != null && (d.askingCents ?? 0) > maxP) return false;
      if (minProfit != null && !((d.eval.headline.profitCents ?? -Infinity) >= minProfit)) return false;
      if (minRoi != null) {
        const roi = d.eval.headline.roi ?? ((d.eval.headline.profitCents ?? 0) > 0 ? Infinity : -Infinity);
        if (!(roi >= minRoi)) return false;
      }
      if (f.status === "open" && !OPEN_STATUSES.includes(d.status)) return false;
      if (f.status !== "open" && f.status !== "all" && d.status !== f.status) return false;
      return true;
    });
  }, [data, f, s]);

  const openOnes = shown.filter((d) => OPEN_STATUSES.includes(d.status));
  const great = openOnes.filter((d) => d.eval.label === "great").sort(byProfit);
  const lowball = openOnes.filter((d) => d.eval.label === "lowball").sort(byProfit);
  const pricing = openOnes.filter((d) => d.eval.label === "needs_pricing" || d.eval.label === "no_asking");
  const pass = openOnes.filter((d) => d.eval.label === "pass").sort(byProfit);
  const flips = shown.filter((d) => ["bought", "listed", "sold"].includes(d.status));
  const passed = shown.filter((d) => d.status === "passed");
  const openDeal = data?.deals.find((d) => d.id === open) || null;
  const offerDeal = data?.deals.find((d) => d.id === offerFor) || null;
  const cardProps = { onOpen: setOpen, onOffer: setOfferFor, onStatus: quickStatus };
  const filtered = data && data.deals.length > 0 && shown.length === 0;
  const empty = data && !data.deals.length && !data.searches.length;
  const monthName = new Date().toLocaleString(undefined, { month: "long" });

  return (
    <div className="os-page">
      <style dangerouslySetInnerHTML={{ __html: FINDER_CSS }} />
      <div className="os-head">
        <div>
          <h1>Finder</h1>
          <p>Underpriced listings you've found, and whether they're worth flipping.</p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <a className="btn ghost" href="/os/settings" style={{ textDecoration: "none" }}>Settings</a>
          <button className="btn" onClick={() => setImporting(true)} disabled={!data}>+ Import listing</button>
        </div>
      </div>

      {notice && <p role={notice.bad ? "alert" : "status"} style={{ fontSize: 13, color: notice.bad ? C.amber : C.green, margin: "0 0 12px" }}>{notice.text}</p>}

      {error && !data ? (
        <div className="panel" role="alert">
          <h2>Couldn't load the Finder</h2>
          <p className="muted" style={{ fontSize: 13.5, margin: "0 0 12px" }}>{error}</p>
          <button className="btn" onClick={() => { setError(""); load(); }}>Try again</button>
        </div>
      ) : !data ? (
        <div aria-busy="true">
          <div className="tiles">{[0, 1, 2, 3].map((i) => <div key={i} className="tile" style={{ height: 92, opacity: 0.5 }} />)}</div>
          <p className="muted" style={{ fontSize: 12.5 }}>Loading your listings…</p>
        </div>
      ) : (
        <>
          {data.hasSample && (
            <div className="panel" style={{ borderColor: C.amber, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <span className="fsample">SAMPLE</span>
              <span style={{ flex: "1 1 240px", fontSize: 13.5 }}>Sample data is showing. Listings and searches marked SAMPLE are made-up examples, not real listings.</span>
              <button className="btn ghost sm" onClick={() => sample(false)} disabled={busy === "sample"}>{busy === "sample" ? "Removing…" : "Remove sample data"}</button>
            </div>
          )}

          <div className="tiles">
            <div className="tile"><div className="k">New deals</div><div className="v">{data.summary.newDeals}</div><div className="s">listings you haven't acted on</div></div>
            <div className="tile"><div className="k">Potential profit</div><div className="v">{signedMoney(data.summary.potentialProfitCents)}</div><div className="s">great deals at asking + lowballs at your max offer</div></div>
            <div className="tile"><div className="k">Offers pending</div><div className="v">{data.summary.offersPending}</div><div className="s">marked Offer sent</div></div>
            <div className="tile"><div className="k">Actual profit · {monthName}</div><div className="v" style={{ color: data.summary.actualProfitMonthCents < 0 ? C.red : C.ink }}>{signedMoney(data.summary.actualProfitMonthCents)}</div><div className="s">from deals sold this month</div></div>
          </div>

          {empty ? (
            <section className="panel" style={{ padding: 22 }}>
              <h2 style={{ fontSize: 18 }}>Find your first flip</h2>
              <ol style={{ margin: "0 0 16px", paddingLeft: 18, color: C.sub, fontSize: 13.5, lineHeight: 1.7 }}>
                <li>Save a search for what you flip — it opens on Facebook Marketplace in a new tab.</li>
                <li>Copy a listing that looks cheap and import it here.</li>
                <li>Add what similar items sold for. You'll get a resale value, your max offer, and an offer message to copy.</li>
              </ol>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="btn" onClick={() => setImporting(true)}>Import a listing</button>
                <button className="btn ghost" onClick={() => sample(true)} disabled={busy === "sample"}>{busy === "sample" ? "Loading…" : "Try it with sample data"}</button>
              </div>
            </section>
          ) : null}

          <SavedSearches
            searches={data.searches}
            settings={s}
            onAdded={(x) => setData((cur) => ({ ...cur, searches: [...cur.searches, x] }))}
            onDeleted={(id) => setData((cur) => ({ ...cur, searches: cur.searches.filter((x) => x.id !== id) }))}
          />

          {data.deals.length > 0 && (
            <section className="panel">
              <div className="ffilters">
                <label className="fld"><span>Category</span>
                  <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value, touched: true })}>
                    <option value="all">All</option>
                    {s.categories.length > 0 && <option value="mine">My categories</option>}
                    {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                  </select>
                </label>
                <label className="fld"><span>Max asking $</span><input inputMode="decimal" value={f.maxPrice} onChange={(e) => setF({ ...f, maxPrice: e.target.value })} placeholder="any" /></label>
                <label className="fld"><span>Min profit $</span><input inputMode="decimal" value={f.minProfit} onChange={(e) => setF({ ...f, minProfit: e.target.value })} placeholder="any" /></label>
                <label className="fld"><span>Min ROI %</span><input inputMode="decimal" value={f.minRoi} onChange={(e) => setF({ ...f, minRoi: e.target.value })} placeholder="any" /></label>
                <label className="fld"><span>Status</span>
                  <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
                    <option value="all">All</option>
                    <option value="open">Open (New, Contacted, Offer sent)</option>
                    {STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
                  </select>
                </label>
              </div>
            </section>
          )}

          {filtered && (
            <div className="panel muted" style={{ fontSize: 13.5 }}>
              No listings match these filters.{" "}
              <button className="mini" onClick={() => setF({ category: "all", maxPrice: "", minProfit: "", minRoi: "", status: "all", touched: true })}>Clear filters</button>
            </div>
          )}

          <Section title="Great deals" hint={`meet $${s.minProfitCents / 100} profit and ${Math.round(s.minRoi * 100)}% ROI at asking`} deals={great} {...cardProps} />
          <Section title="Lowball opportunities" hint={`your max offer is at least ${Math.round(s.lowballFloor * 100)}% of asking`} deals={lowball} {...cardProps} />
          <Section title="Needs pricing" hint="add comps to see the numbers" deals={pricing} {...cardProps} />
          {data.deals.length > 0 && !great.length && !lowball.length && !filtered && (
            <p className="muted" style={{ fontSize: 13.5, margin: "18px 0" }}>No great deals or lowball opportunities right now. Import more listings, or add comps to the ones that need pricing.</p>
          )}
          <Section title="Your flips" hint="bought, listed and sold — estimate vs actual" deals={flips} {...cardProps} />
          {pass.length > 0 && (
            <details className="fmore">
              <summary>Pass · {pass.length} that don't clear your minimums</summary>
              <div className="fgrid">{pass.map((d) => <Card key={d.id} d={d} {...cardProps} />)}</div>
            </details>
          )}
          {passed.length > 0 && (
            <details className="fmore">
              <summary>Passed · {passed.length} you've passed on</summary>
              <div className="fgrid">{passed.map((d) => <Card key={d.id} d={d} {...cardProps} />)}</div>
            </details>
          )}
        </>
      )}

      {importing && (
        <ImportSheet
          onClose={() => setImporting(false)}
          onOpenExisting={(id) => { setImporting(false); setOpen(id); }}
          onSaved={(deal) => { setImporting(false); applyDeal(deal); setOpen(deal.id); }}
        />
      )}
      {openDeal && <DealSheet key={openDeal.id} deal={openDeal} settings={s} ebayOn={data.ebay} onChange={applyDeal} onClose={() => setOpen(null)} />}
      {offerDeal && <OfferSheet deal={offerDeal} onClose={() => setOfferFor(null)} />}
      {moving && <StatusDialog deal={moving.deal} status={moving.status} settings={s} onCancel={() => setMoving(null)} onDone={(d) => { setMoving(null); applyDeal(d); }} />}
    </div>
  );
}
