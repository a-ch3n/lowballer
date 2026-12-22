"use client";

import { useState } from "react";

import { ebaySoldSearchUrl } from "@/lib/finder/marketplaceUrl";
import { usedPrice } from "@/lib/finder/math";
import { offerMessage } from "@/lib/finder/message";
import { CATEGORIES, categoryLabel } from "@/lib/finder/settings";
import { STATUS_LABEL, STATUSES } from "@/lib/finder/status";
import { C, mono } from "@/lib/theme";

import { CHANNEL_LIST } from "../ui";

import { api, CopyButton, dollarsIn, LabelChip, money, pct, Sheet, signedMoney, toDollarField, Warnings } from "./shared";

/* One listing, in full: comps → resale value, the math, warnings, the
   offer message, status, and (once bought) estimate vs actual. */

const CONF = { high: "High confidence", medium: "Medium confidence", low: "Low confidence" };

/** Moving to Bought / Listed / Sold asks for the money first. */
export function StatusDialog({ deal, status, settings, onDone, onCancel }) {
  const needsBuy = (status === "bought" || status === "sold") && !deal.actual.buyCents;
  const [buy, setBuy] = useState(toDollarField(deal.eval.openingOfferCents ?? deal.askingCents));
  const [sell, setSell] = useState(toDollarField(deal.eval.resale.valueCents));
  const [fees, setFees] = useState("");
  const [list, setList] = useState(toDollarField(deal.eval.resale.valueCents));
  const [channel, setChannel] = useState("fb_local");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const sellC = dollarsIn(sell);
  const estFee = sellC ? Math.round(sellC * settings.feePct) + settings.feeFixedCents : null;

  async function go(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const body = { status, channel };
      if (needsBuy) body.buyCents = dollarsIn(buy);
      if (status === "sold") { body.sellCents = sellC; if (fees !== "") body.feesCents = dollarsIn(fees) ?? 0; }
      if (status === "listed") body.listPriceCents = dollarsIn(list);
      const r = await api(`/api/finder/listings/${deal.id}/status`, { method: "POST", body });
      onDone(r.deal);
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  }

  return (
    <Sheet title={`Mark as ${STATUS_LABEL[status]}`} onClose={onCancel}>
      <form onSubmit={go} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>{deal.title}</p>
        {needsBuy && (
          <label className="fld"><span>What did you pay?</span>
            <input autoFocus inputMode="decimal" placeholder="$" value={buy} onChange={(e) => setBuy(e.target.value)} />
          </label>
        )}
        {status === "listed" && (
          <label className="fld"><span>List price (optional)</span>
            <input inputMode="decimal" placeholder="$" value={list} onChange={(e) => setList(e.target.value)} />
          </label>
        )}
        {status === "sold" && (
          <>
            <label className="fld"><span>What did it sell for?</span>
              <input autoFocus={!needsBuy} inputMode="decimal" placeholder="$" value={sell} onChange={(e) => setSell(e.target.value)} />
            </label>
            <label className="fld"><span>Selling fees</span>
              <input inputMode="decimal" placeholder={estFee != null ? `${money(estFee)} from your fee settings` : "$"} value={fees} onChange={(e) => setFees(e.target.value)} />
              <em>Leave blank to use your fee settings. Enter 0 for a cash sale with no fees.</em>
            </label>
          </>
        )}
        {(status === "listed" || status === "sold") && (
          <label className="fld"><span>{status === "listed" ? "Listed on" : "Sold on"}</span>
            <select value={channel} onChange={(e) => setChannel(e.target.value)}>
              {CHANNEL_LIST.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
        )}
        {(needsBuy || status === "sold") && <p className="muted" style={{ margin: 0, fontSize: 12 }}>Recorded in this deal's books, so you can compare the estimate with what really happened.</p>}
        {err && <p role="alert" style={{ color: C.amber, fontSize: 13, margin: 0 }}>{err}</p>}
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn" type="submit" disabled={busy}>{busy ? "Saving…" : `Mark ${STATUS_LABEL[status]}`}</button>
          <button className="btn ghost" type="button" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </Sheet>
  );
}

export function OfferSheet({ deal, onClose }) {
  const [text, setText] = useState(() => offerMessage({ title: deal.title, openingCents: deal.eval.openingOfferCents, askingCents: deal.askingCents }));
  return (
    <Sheet title="Offer message" onClose={onClose}>
      <p className="muted" style={{ margin: "0 0 10px", fontSize: 13 }}>
        {deal.eval.openingOfferCents != null
          ? <>Opens at <b style={{ color: C.accentText, fontFamily: mono }}>{money(deal.eval.openingOfferCents)}</b> — your max is {money(deal.eval.maxOfferCents)}. Edit it however you like.</>
          : "Add comps first to get a suggested offer. Meanwhile, here's a question for the seller."}
      </p>
      <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} aria-label="Offer message" />
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}>
        <CopyButton text={text} label="Copy offer message" className="btn" />
        {deal.sourceUrl && <a className="btn ghost" href={deal.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>Open listing ↗</a>}
      </div>
      <p className="muted" style={{ fontSize: 12, margin: "10px 0 0" }}>You send it yourself on Facebook. Nothing is ever sent from Lowballer.</p>
    </Sheet>
  );
}

export function DealSheet({ deal, settings, ebayOn, onChange, onClose }) {
  const [compPrice, setCompPrice] = useState("");
  const [compNote, setCompNote] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState(null);
  const [moving, setMoving] = useState(null);
  const [costs, setCosts] = useState({ shipping: toDollarField(deal.costs.shippingCents), travel: toDollarField(deal.costs.travelCents), repairs: toDollarField(deal.costs.repairsCents) });
  const [edit, setEdit] = useState(null);
  const [offer, setOffer] = useState(() => offerMessage({ title: deal.title, openingCents: deal.eval.openingOfferCents, askingCents: deal.askingCents }));
  const ev = deal.eval;

  async function patch(body, what) {
    setBusy(what);
    setMsg(null);
    try {
      const r = await api(`/api/finder/listings/${deal.id}`, { method: "PATCH", body });
      onChange(r.deal);
      return r.deal;
    } catch (e) {
      setMsg({ bad: true, text: e.message });
      return null;
    } finally {
      setBusy("");
    }
  }

  async function addComp(e) {
    e.preventDefault();
    const priceCents = dollarsIn(compPrice);
    if (!priceCents) { setMsg({ bad: true, text: "Enter what a comparable item sold for." }); return; }
    const next = [...deal.comps, { id: `m${Date.now().toString(36)}`, priceCents, source: "manual", note: compNote.trim() || undefined }];
    const d = await patch({ comps: next }, "comp");
    if (d) {
      setCompPrice("");
      setCompNote("");
      setOffer(offerMessage({ title: d.title, openingCents: d.eval.openingOfferCents, askingCents: d.askingCents }));
    }
  }
  async function removeComp(id) {
    const d = await patch({ comps: deal.comps.filter((c) => c.id !== id) }, "comp");
    if (d) setOffer(offerMessage({ title: d.title, openingCents: d.eval.openingOfferCents, askingCents: d.askingCents }));
  }
  async function ebay() {
    setBusy("ebay");
    setMsg(null);
    try {
      const r = await api(`/api/finder/listings/${deal.id}/ebay`, { method: "POST", body: { query: deal.title } });
      onChange(r.deal);
      setOffer(offerMessage({ title: r.deal.title, openingCents: r.deal.eval.openingOfferCents, askingCents: r.deal.askingCents }));
      setMsg({ text: `Added ${r.added} eBay asking prices${r.dropped ? ` (skipped ${r.dropped} far-off ones — accessories or bundles)` : ""}.` });
    } catch (e) {
      setMsg({ bad: true, text: e.message });
    } finally {
      setBusy("");
    }
  }
  async function saveCosts(e) {
    e.preventDefault();
    const d = await patch({ costs: { shippingCents: dollarsIn(costs.shipping), travelCents: dollarsIn(costs.travel), repairsCents: dollarsIn(costs.repairs) } }, "costs");
    if (d) {
      setMsg({ text: "Costs saved." });
      setOffer(offerMessage({ title: d.title, openingCents: d.eval.openingOfferCents, askingCents: d.askingCents }));
    }
  }
  async function changeStatus(status) {
    if (status === deal.status) return;
    if (status === "bought" || status === "sold" || status === "listed") { setMoving(status); return; }
    setBusy("status");
    setMsg(null);
    try {
      const r = await api(`/api/finder/listings/${deal.id}/status`, { method: "POST", body: { status } });
      onChange(r.deal);
    } catch (e) {
      setMsg({ bad: true, text: e.message });
    } finally {
      setBusy("");
    }
  }
  async function saveEdit(e) {
    e.preventDefault();
    const d = await patch(
      { title: edit.title, askingCents: dollarsIn(edit.asking), category: edit.category || null, location: edit.location, condition: edit.condition, description: edit.description, url: edit.url },
      "edit"
    );
    if (d) setEdit(null);
  }

  const fee = ev.feeCents;
  const flips = deal.status === "bought" || deal.status === "listed" || deal.status === "sold";

  return (
    <Sheet title={deal.title} onClose={onClose} wide>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        {deal.sample && <span className="fsample">SAMPLE</span>}
        <LabelChip label={ev.label} />
        <span className="chip">{categoryLabel(deal.category)}</span>
        <span className="muted" style={{ fontSize: 13, fontFamily: mono }}>asking {money(deal.askingCents)}</span>
        {deal.sourceUrl ? <a href={deal.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13 }}>Open listing ↗</a> : <span className="muted" style={{ fontSize: 12 }}>{deal.sample ? "Sample — no real listing" : "No link saved"}</span>}
      </div>
      {msg && <p role={msg.bad ? "alert" : "status"} style={{ fontSize: 13, color: msg.bad ? C.amber : C.green, margin: "0 0 12px" }}>{msg.text}</p>}

      <section>
        <h5>Resale value</h5>
        {ev.resale.valueCents == null ? (
          <p style={{ margin: "0 0 10px", fontSize: 13.5 }}>
            <b>Needs pricing.</b> <span className="muted">Add what comparable items actually sold for — the median becomes the resale value. No value is ever guessed.</span>
          </p>
        ) : (
          <p style={{ margin: "0 0 10px", fontSize: 13.5 }}>
            <b style={{ fontFamily: mono, fontSize: 20 }}>{money(ev.resale.valueCents)}</b>{" "}
            <span className="muted">median of {ev.resale.count} comp{ev.resale.count === 1 ? "" : "s"} · {CONF[ev.resale.confidence]} · range {money(ev.resale.lowCents)}–{money(ev.resale.highCents)}</span>
          </p>
        )}
        {deal.comps.length > 0 && (
          <table style={{ marginBottom: 10 }}>
            <tbody>
              {deal.comps.map((c) => (
                <tr key={c.id}>
                  <td style={{ fontFamily: mono, whiteSpace: "nowrap" }}>
                    {money(usedPrice(c, settings.activeDiscount))}
                    {c.source === "ebay_active" && <div className="muted" style={{ fontSize: 11 }}>asking {money(c.priceCents)} −{Math.round(settings.activeDiscount * 100)}%</div>}
                  </td>
                  <td style={{ fontSize: 12.5 }}>
                    <span className="chip" style={c.source === "ebay_active" ? { color: C.amber, borderColor: C.amber } : undefined}>{c.source === "ebay_active" ? "eBay ACTIVE asking price" : "Sale price you entered"}</span>{" "}
                    {c.url ? <a href={c.url} target="_blank" rel="noopener noreferrer">{(c.title || "listing").slice(0, 60)}</a> : <span className="muted">{c.note || ""}</span>}
                  </td>
                  <td style={{ width: 34 }}><button className="mini" onClick={() => removeComp(c.id)} disabled={!!busy} aria-label="Remove comp">✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <form onSubmit={addComp} className="frow">
          <input inputMode="decimal" placeholder="Sold for $" value={compPrice} onChange={(e) => setCompPrice(e.target.value)} aria-label="Comparable sale price" style={{ flex: "0 1 120px" }} />
          <input placeholder="Where / note (optional)" value={compNote} onChange={(e) => setCompNote(e.target.value)} aria-label="Comp note" />
          <button className="btn sm" type="submit" disabled={busy === "comp"} style={{ flex: "0 0 auto" }}>{busy === "comp" ? "Adding…" : "Add comp"}</button>
        </form>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
          <a className="btn ghost sm" href={ebaySoldSearchUrl(deal.title)} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>eBay sold listings ↗</a>
          <button className="btn ghost sm" onClick={ebay} disabled={!ebayOn || busy === "ebay"} title={ebayOn ? "" : "Set EBAY_CLIENT_ID and EBAY_CLIENT_SECRET to turn this on"}>
            {busy === "ebay" ? "Looking up…" : "Add eBay asking prices"}
          </button>
        </div>
        <p className="muted" style={{ fontSize: 11.5, margin: "8px 0 0" }}>
          {ebayOn
            ? `eBay prices are what sellers are ASKING on active listings, not what things sold for — they're discounted ${Math.round(settings.activeDiscount * 100)}% (change in Settings). Sold prices you enter count as-is.`
            : "eBay asking-price lookup is off (no eBay API keys). Use the sold-listings link and add prices by hand."}
        </p>
      </section>

      <section>
        <h5>The math</h5>
        {ev.resale.valueCents == null ? (
          <p className="muted" style={{ fontSize: 13, margin: 0 }}>Add at least one comp to see profit, ROI and your max offer.</p>
        ) : (
          <>
            <table className="fmath">
              <tbody>
                <tr><td>Resale value</td><td>{money(ev.resale.valueCents)}</td></tr>
                <tr><td>Selling fees ({+(settings.feePct * 100).toFixed(2)}% + ${(settings.feeFixedCents / 100).toFixed(2)})</td><td>−{money(fee)}</td></tr>
                <tr><td>Shipping · travel · repairs</td><td>−{money(ev.costs.total)}</td></tr>
                <tr className="tot"><td>Left before the purchase price</td><td>{signedMoney(ev.resale.valueCents - fee - ev.costs.total)}</td></tr>
                <tr><td>At asking ({money(deal.askingCents)})</td><td>{signedMoney(ev.profitAtAskingCents)} · {pct(ev.roiAtAsking)} ROI</td></tr>
                <tr><td><b>Max offer</b> <span className="muted">(≥ {money(settings.minProfitCents)} profit and ≥ {pct(settings.minRoi)} ROI{settings.maxBuyCents ? `, ≤ ${money(settings.maxBuyCents)}` : ""})</span></td><td style={{ color: C.accentText }}><b>{ev.maxOfferCents == null ? "None works" : money(ev.maxOfferCents)}</b></td></tr>
                <tr><td>Opening offer ({pct(settings.openingPct)} of max, never above asking)</td><td style={{ color: C.accentText }}>{money(ev.openingOfferCents)}</td></tr>
              </tbody>
            </table>
          </>
        )}
        <form onSubmit={saveCosts} style={{ marginTop: 12 }}>
          <div className="frow">
            <label className="fld"><span>Shipping $</span><input inputMode="decimal" placeholder={`${settings.shippingCents / 100} (default)`} value={costs.shipping} onChange={(e) => setCosts({ ...costs, shipping: e.target.value })} /></label>
            <label className="fld"><span>Travel $</span><input inputMode="decimal" placeholder={`${settings.travelCents / 100} (default)`} value={costs.travel} onChange={(e) => setCosts({ ...costs, travel: e.target.value })} /></label>
            <label className="fld"><span>Repairs $</span><input inputMode="decimal" placeholder={`${settings.repairsCents / 100} (default)`} value={costs.repairs} onChange={(e) => setCosts({ ...costs, repairs: e.target.value })} /></label>
          </div>
          <button className="btn ghost sm" type="submit" disabled={busy === "costs"} style={{ marginTop: 8 }}>{busy === "costs" ? "Saving…" : "Save costs for this listing"}</button>
        </form>
      </section>

      {deal.warnings.length > 0 && (
        <section>
          <h5>Warnings</h5>
          <Warnings list={deal.warnings} />
        </section>
      )}

      <section>
        <h5>Offer message</h5>
        <textarea rows={4} value={offer} onChange={(e) => setOffer(e.target.value)} aria-label="Offer message" />
        <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
          <CopyButton text={offer} label="Copy offer message" />
          <span className="muted" style={{ fontSize: 12 }}>You send it yourself — nothing is sent from here.</span>
        </div>
      </section>

      <section>
        <h5>Status</h5>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {STATUSES.map((s) => (
            <button key={s} className={s === deal.status ? "btn sm" : "btn ghost sm"} onClick={() => changeStatus(s)} disabled={busy === "status"} aria-pressed={s === deal.status}>
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>
        {flips && (
          <table className="fmath" style={{ marginTop: 12 }}>
            <tbody>
              <tr><td>Bought for</td><td>{money(deal.actual.buyCents)}</td></tr>
              {deal.status === "sold" && <tr><td>Sold for</td><td>{money(deal.actual.sellCents)}</td></tr>}
              <tr><td>Estimated profit when you bought it</td><td>{deal.estimateAtBuy ? signedMoney(deal.estimateAtBuy.profitCents) : "—"}</td></tr>
              {deal.status === "sold" && (
                <tr className="tot"><td>Actual profit (from this deal's books)</td><td style={{ color: (deal.actual.profitCents ?? 0) < 0 ? C.red : C.green }}>{signedMoney(deal.actual.profitCents)}</td></tr>
              )}
            </tbody>
          </table>
        )}
        {flips && <p className="muted" style={{ fontSize: 12, margin: "8px 0 0" }}>Add repair or other costs in the <a href={`/os/deals/${deal.id}#money`}>deal's money tab</a>.</p>}
      </section>

      <section>
        {!edit ? (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn ghost sm" onClick={() => setEdit({ title: deal.title, asking: toDollarField(deal.askingCents), category: deal.category || "", location: deal.locationText, condition: deal.condition, description: deal.description, url: deal.sourceUrl || "" })}>Edit details</button>
            <button className="btn ghost sm" onClick={async () => { if (await patch({ archived: true }, "archive")) onClose(); }}>Remove listing</button>
          </div>
        ) : (
          <form onSubmit={saveEdit} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <h5>Details</h5>
            <label className="fld"><span>Title</span><input required value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></label>
            <div className="frow">
              <label className="fld"><span>Asking $</span><input inputMode="decimal" value={edit.asking} onChange={(e) => setEdit({ ...edit, asking: e.target.value })} /></label>
              <label className="fld"><span>Category</span>
                <select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>
                  <option value="">Uncategorized</option>
                  {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              </label>
            </div>
            <div className="frow">
              <label className="fld"><span>Location</span><input value={edit.location} onChange={(e) => setEdit({ ...edit, location: e.target.value })} /></label>
              <label className="fld"><span>Condition</span><input value={edit.condition} onChange={(e) => setEdit({ ...edit, condition: e.target.value })} /></label>
            </div>
            <label className="fld"><span>Listing link</span><input value={edit.url} onChange={(e) => setEdit({ ...edit, url: e.target.value })} placeholder="https://www.facebook.com/marketplace/item/…" /></label>
            <label className="fld"><span>Description</span><textarea rows={4} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn sm" type="submit" disabled={busy === "edit"}>{busy === "edit" ? "Saving…" : "Save details"}</button>
              <button className="btn ghost sm" type="button" onClick={() => setEdit(null)}>Cancel</button>
            </div>
          </form>
        )}
      </section>

      {moving && <StatusDialog deal={deal} status={moving} settings={settings} onCancel={() => setMoving(null)} onDone={(d) => { setMoving(null); onChange(d); }} />}
    </Sheet>
  );
}
