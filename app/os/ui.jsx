"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";

import { CHANNELS, sellerFeeCents } from "@/lib/sources/fees";
import { C, display, fmt, mono } from "@/lib/theme";

/* The Lowballer OS workspace: one shell (sidebar on desktop, tabs on
   phones) around Overview, Deals, Inventory, Books and Settings. Shared
   bits for those pages live here too. Nothing in the OS contacts a seller,
   bids, buys, lists or posts — it records what the user did. */

export const STATES = [
  ["watching", "Watching"],
  ["analyzed", "Analyzed"],
  ["contacted", "Contacted"],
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
export const LABEL = Object.fromEntries(STATES);
export const VERTICAL = { car: "Car", salvage: "Salvage", goods: "Item", realestate: "Property" };
export const cents = (v) => (v == null ? "—" : fmt(v / 100));
export const signed = (v) => (v == null ? "—" : `${v < 0 ? "−" : ""}${fmt(Math.abs(v) / 100)}`);
export const when = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "");
export const toCents = (s) => {
  const n = Number(String(s ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
};
export const CHANNEL_LIST = Object.entries(CHANNELS).map(([id, c]) => ({ id, label: c.label }));

const MeCtx = createContext(null);
export const useMe = () => useContext(MeCtx);

export function openInAppraiser(resultId) {
  try { sessionStorage.setItem("lb_open_result", resultId); } catch {}
  window.location.href = "/";
}

/** Moves a deal; acquired / listed / sold ask for the money first. */
export function MoveDialog({ deal, to, onDone, onCancel }) {
  const [amount, setAmount] = useState(to === "listed" && deal.listPriceCents ? String(deal.listPriceCents / 100) : "");
  const [channel, setChannel] = useState(deal.listedOn || (deal.vertical === "goods" ? "ebay" : "fb_local"));
  const [fees, setFees] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const amt = toCents(amount);
  const estFee = to === "sold" && amt ? sellerFeeCents(channel, amt) : null;

  async function go(e) {
    e?.preventDefault();
    setBusy(true);
    setErr("");
    const body = { state: to };
    if (to === "acquired" || to === "sold") body.amountCents = amt || undefined;
    if (to === "listed") { body.listPriceCents = amt || undefined; body.channel = channel; }
    if (to === "sold") { body.channel = channel; if (fees.trim()) body.feesCents = toCents(fees) || 0; }
    const r = await fetch(`/api/deals/${deal.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(j.error || "Couldn't move it."); return; }
    onDone(j);
  }

  const q = { acquired: "What did you pay?", listed: "What's it listed for?", sold: "What did it sell for?" }[to];
  return (
    <div className="os-modal-bg" onClick={onCancel}>
      <form className="os-modal" onClick={(e) => e.stopPropagation()} onSubmit={go}>
        <h3>{deal.title}</h3>
        <p className="muted" style={{ margin: "2px 0 14px", fontSize: 13 }}>Move to <b style={{ color: C.ink }}>{LABEL[to]}</b></p>
        {q && (
          <label className="fld">
            <span>{q}</span>
            <input autoFocus inputMode="decimal" placeholder="$" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
        )}
        {(to === "listed" || to === "sold") && (
          <label className="fld" style={{ marginTop: 10 }}>
            <span>{to === "listed" ? "Listed on" : "Sold on"}</span>
            <select value={channel} onChange={(e) => setChannel(e.target.value)}>
              {CHANNEL_LIST.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
        )}
        {to === "sold" && (
          <label className="fld" style={{ marginTop: 10 }}>
            <span>Selling fees</span>
            <input inputMode="decimal" placeholder={estFee != null ? `${cents(estFee)} estimated from the fee table` : "$"} value={fees} onChange={(e) => setFees(e.target.value)} />
            <em>Leave blank to use the estimate. Enter 0 for none.</em>
          </label>
        )}
        {(to === "acquired" || to === "sold") && <p className="muted" style={{ fontSize: 12, margin: "10px 0 0" }}>Goes in this deal's books. You can edit entries on the deal page.</p>}
        {err && <p style={{ color: C.amber, fontSize: 12.5 }}>{err}</p>}
        <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
          <button className="btn" type="submit" disabled={busy}>{busy ? "Saving…" : "Move"}</button>
          <button className="btn ghost" type="button" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

export const needsMoney = (to) => to === "acquired" || to === "listed" || to === "sold";

const NAV = [
  ["/os", "Finder", "M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.5 15.5L20 20"],
  ["/os/overview", "Overview", "M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z"],
  ["/os/deals", "Deals", "M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v6h-4z"],
  ["/os/inventory", "Inventory", "M20 7l-8-4-8 4 8 4 8-4zm-16 4l8 4 8-4M4 15l8 4 8-4"],
  ["/os/books", "Books", "M5 4h11l3 3v13H5zM8 10h8M8 14h8M8 18h5"],
  ["/os/settings", "Settings", "M12 15a3 3 0 100-6 3 3 0 000 6zm7.4-3a7.4 7.4 0 00-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 00-2-1.2L14.5 3h-5l-.4 2.6a7 7 0 00-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 000 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 002 1.2l.4 2.6h5l.4-2.6a7 7 0 002-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z"],
];

function Icon({ d }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export function OsShell({ children }) {
  const path = usePathname() || "/os";
  const [me, setMe] = useState(null);

  useEffect(() => {
    (async () => {
      const m = await fetch("/api/me").then((r) => r.json()).catch(() => ({}));
      setMe(m || {});
      if (!m?.email) return;
      // Claim this device's saved results once per account.
      try {
        const flag = `lb_claimed:${m.email}`;
        const ids = JSON.parse(localStorage.getItem("lb_deals") || "[]").map((d) => d.id).filter(Boolean);
        if (ids.length && !localStorage.getItem(flag)) {
          await fetch("/api/deals/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ resultIds: ids }) });
          localStorage.setItem(flag, "1");
        }
      } catch {}
    })();
  }, []);

  async function signOut() {
    try { await fetch("/api/auth/logout", { method: "POST" }); } catch {}
    window.location.href = "/";
  }

  const active = (href) => (href === "/os" ? path === "/os" : path.startsWith(href));

  return (
    <div className="os">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <aside className="os-side">
        <a className="os-brand" href="/">
          <svg width="24" height="24" viewBox="0 0 32 32" aria-hidden="true">
            <rect x="0.5" y="0.5" width="31" height="31" rx="7" fill="#0A0B0D" stroke={C.line2} />
            <path d="M9 5H23V15L16 27L9 15Z" fill={C.accent} />
            <circle cx="16" cy="10" r="1.8" fill="#0A0B0D" />
          </svg>
          <span>lowballer</span>
          <span className="os-tag">OS</span>
        </a>
        <nav className="os-nav">
          {NAV.map(([href, label, icon]) => (
            <a key={href} href={href} className={active(href) ? "on" : ""}>
              <Icon d={icon} />
              <span>{label}</span>
            </a>
          ))}
        </nav>
        <a className="btn os-new" href="/">+ New<span className="os-long"> appraisal</span></a>
        {me?.email && (
          <div className="os-me">
            <div className="os-email">{me.email}</div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6 }}>
              <span className={`os-plan ${me.pro ? "pro" : ""}`}>{me.pro ? "PRO" : me.freePreviews?.left ? "1 free appraisal" : "Free plan"}</span>
              <button className="mini" onClick={signOut}>Sign out</button>
            </div>
          </div>
        )}
      </aside>
      <main className="os-main">
        {me === null ? (
          <p className="muted" style={{ fontFamily: mono, fontSize: 12, padding: 24 }}>Loading…</p>
        ) : !me.email ? (
          <div style={{ maxWidth: 520, margin: "80px auto", padding: 24, textAlign: "center" }}>
            <h1 style={{ fontFamily: display, fontSize: 26, margin: "0 0 10px" }}>Run your flips in one place</h1>
            <p className="muted" style={{ lineHeight: 1.5 }}>
              Every appraisal becomes a deal you track from first look to sold — with your costs, recon and profit. Sign in with your email; deals you've run on this device come with you.
            </p>
            <a className="btn" href="/?signin=1" style={{ display: "inline-block", marginTop: 12, textDecoration: "none" }}>Sign in</a>
          </div>
        ) : (
          <MeCtx.Provider value={me}>{children}</MeCtx.Provider>
        )}
      </main>
    </div>
  );
}

const CSS = `
  * { box-sizing: border-box; }
  body { margin: 0; background: ${C.bg}; }
  .os { min-height: 100vh; background: ${C.bg}; color: ${C.ink}; font-family: Inter, system-ui, sans-serif; display: grid; grid-template-columns: 224px 1fr; }
  .os-side { position: sticky; top: 0; height: 100vh; border-right: 1px solid ${C.line}; padding: 16px 12px; display: flex; flex-direction: column; gap: 14px; background: ${C.bg}; }
  .os-brand { display: flex; align-items: center; gap: 8px; color: ${C.ink}; text-decoration: none; font-family: ${display}; font-weight: 700; letter-spacing: -0.02em; padding: 2px 6px 8px; }
  .os-tag { font-family: ${mono}; font-size: 10.5px; color: ${C.accentText}; border: 1px solid ${C.accent}; border-radius: 6px; padding: 1px 5px; }
  .os-nav { display: flex; flex-direction: column; gap: 2px; }
  .os-nav a { display: flex; align-items: center; gap: 10px; padding: 9px 10px; border-radius: 10px; color: ${C.sub}; text-decoration: none; font-size: 13.5px; font-weight: 600; }
  .os-nav a:hover { color: ${C.ink}; background: ${C.surface}; }
  .os-nav a.on { color: ${C.ink}; background: ${C.surface2}; box-shadow: inset 2px 0 0 ${C.accent}; }
  .os-new { text-align: center; text-decoration: none; }
  .os-me { margin-top: auto; border-top: 1px solid ${C.line}; padding: 12px 6px 0; }
  .os-email { font-size: 12px; color: ${C.sub}; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .os-plan { font-family: ${mono}; font-size: 10.5px; color: ${C.sub}; border: 1px solid ${C.line2}; border-radius: 999px; padding: 2px 7px; }
  .os-plan.pro { color: ${C.accentText}; border-color: ${C.accent}; }
  .os-main { min-width: 0; }
  .os-page { max-width: 1180px; margin: 0 auto; padding: 22px 22px 48px; }
  .os-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
  .os-head h1 { font-family: ${display}; font-size: 24px; margin: 0; letter-spacing: -0.02em; }
  .os-head p { margin: 4px 0 0; color: ${C.sub}; font-size: 13px; }
  @media (max-width: 820px) {
    .os { grid-template-columns: 1fr; }
    .os-side { position: sticky; z-index: 10; height: auto; flex-direction: row; align-items: center; padding: 8px 10px; border-right: 0; border-bottom: 1px solid ${C.line}; overflow-x: auto; gap: 8px; }
    .os-brand { padding: 0 4px; } .os-brand span:not(.os-tag) { display: none; }
    .os-nav { flex-direction: row; } .os-nav a { padding: 7px 9px; white-space: nowrap; } .os-nav a span { display: none; }
    .os-nav a.on { box-shadow: inset 0 -2px 0 ${C.accent}; }
    .os-new { white-space: nowrap; padding: 7px 10px; font-size: 12px; }
    .os-me { display: none; }
    .os-long { display: none; }
    .os-page { padding: 16px 14px 40px; }
  }
  .muted { color: ${C.sub}; }
  .panel { background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 14px; padding: 16px; margin-bottom: 14px; }
  .panel h2 { font-family: ${display}; font-size: 15px; margin: 0 0 12px; }
  .chip { font-size: 10.5px; font-weight: 650; color: ${C.sub}; border: 1px solid ${C.line2}; border-radius: 999px; padding: 2px 7px; white-space: nowrap; }
  .btn { display: inline-block; background: ${C.accent}; color: ${C.accentInk}; border: 0; border-radius: 10px; padding: 8px 14px; font: inherit; font-size: 13px; font-weight: 650; cursor: pointer; }
  .btn:disabled { opacity: .55; cursor: default; }
  .btn.sm { padding: 6px 11px; font-size: 12.5px; }
  .ghost, .btn.ghost { background: ${C.surface2}; color: ${C.ink}; border: 1px solid ${C.line2}; }
  .mini { background: ${C.surface}; color: ${C.ink}; border: 1px solid ${C.line2}; border-radius: 8px; padding: 4px 8px; font: inherit; font-size: 11.5px; cursor: pointer; }
  .mini:disabled { opacity: .5; cursor: default; }
  input, select, textarea { background: ${C.surface2}; color: ${C.ink}; border: 1px solid ${C.line2}; border-radius: 10px; padding: 8px 10px; font: inherit; font-size: 13px; }
  .fld { display: flex; flex-direction: column; gap: 4px; }
  .fld span { font-size: 11.5px; color: ${C.sub}; font-weight: 600; }
  .fld em { font-size: 11px; color: ${C.sub}; font-style: normal; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; color: ${C.sub}; font-weight: 600; font-size: 11.5px; padding: 9px 10px; border-bottom: 1px solid ${C.line}; white-space: nowrap; }
  td { padding: 9px 10px; border-bottom: 1px solid ${C.line}; }
  td.num, th.num { text-align: right; font-family: ${mono}; white-space: nowrap; }
  a { color: ${C.accentText}; }
  a.plain { color: ${C.ink}; text-decoration: none; } a.plain:hover { text-decoration: underline; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; margin-bottom: 14px; }
  .tile { background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 14px; padding: 14px 16px; }
  .tile .k { font-size: 12px; color: ${C.sub}; font-weight: 600; }
  .tile .v { font-family: ${mono}; font-size: 26px; font-weight: 600; margin-top: 6px; letter-spacing: -0.02em; }
  .tile .s { font-size: 12px; color: ${C.sub}; margin-top: 4px; }
  .os-modal-bg { position: fixed; inset: 0; background: rgba(0,0,0,.6); display: flex; align-items: center; justify-content: center; z-index: 50; padding: 16px; }
  .os-modal { width: 100%; max-width: 380px; background: ${C.surface}; border: 1px solid ${C.line2}; border-radius: 16px; padding: 20px; }
  .os-modal h3 { margin: 0; font-family: ${display}; font-size: 17px; }
  .os-modal input, .os-modal select { width: 100%; }
`;
