"use client";

import { useState } from "react";

import { LABEL_TEXT } from "@/lib/finder/math";
import { C, fmt } from "@/lib/theme";

/* Small pieces shared by the Finder screens. */

export async function api(path, { method = "GET", body } = {}) {
  const r = await fetch(path, {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(j.detail || (r.status === 401 ? "Your session ended — sign in again." : `Request failed (${r.status}).`));
    e.status = r.status;
    e.data = j;
    throw e;
  }
  return j;
}

export const money = (c) => (c == null ? "—" : fmt(c / 100));
export const signedMoney = (c) => (c == null ? "—" : `${c < 0 ? "−" : ""}${fmt(Math.abs(c) / 100)}`);
export const pct = (r) => (r == null ? "—" : `${Math.round(r * 100)}%`);
export const dollarsIn = (s) => {
  if (s === "" || s == null) return null;
  const n = Number(String(s).replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
};
export const toDollarField = (c) => (c == null ? "" : String(c / 100));

export const LABEL_STYLE = {
  great: { color: C.green, border: C.green },
  lowball: { color: C.amber, border: C.amber },
  pass: { color: C.sub, border: C.line2 },
  needs_pricing: { color: C.ink, border: C.line2 },
  no_asking: { color: C.ink, border: C.line2 },
};
export function LabelChip({ label }) {
  const s = LABEL_STYLE[label] || LABEL_STYLE.pass;
  return (
    <span className="chip" style={{ color: s.color, borderColor: s.border, fontWeight: 700 }}>
      {label === "great" ? "★ " : label === "lowball" ? "↓ " : ""}
      {LABEL_TEXT[label]}
    </span>
  );
}

export const LEVEL = { high: { color: C.red, word: "High risk" }, medium: { color: C.amber, word: "Check" }, low: { color: C.sub, word: "Note" } };
export function Warnings({ list, compact = false }) {
  if (!list?.length) return null;
  return (
    <ul className="fwarn" aria-label="Warnings">
      {list.map((w) => (
        <li key={w.id} style={{ borderColor: LEVEL[w.level].color }}>
          <span aria-hidden="true" style={{ color: LEVEL[w.level].color }}>⚠</span>
          <span>
            <b>{w.title}</b>
            <span className="muted"> · {LEVEL[w.level].word}</span>
            {!compact && <span className="fwarn-d">{w.detail}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export function CopyButton({ text, label = "Copy", className = "btn sm" }) {
  const [state, setState] = useState("");
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        setState((await copyText(text)) ? "Copied ✓" : "Couldn't copy — select the text and copy it");
        setTimeout(() => setState(""), 2500);
      }}
    >
      {state || label}
    </button>
  );
}

export function Sheet({ title, onClose, children, wide = false }) {
  return (
    <div className="fsheet-bg" onClick={onClose}>
      <div className={`fsheet ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="fsheet-head">
          <h3>{title}</h3>
          <button className="mini" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="fsheet-body">{children}</div>
      </div>
    </div>
  );
}

export const FINDER_CSS = `
  .fgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; }
  .fcard { background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 14px; padding: 14px; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
  .fcard.sample { border-style: dashed; }
  .fcard h4 { margin: 0; font-size: 14.5px; line-height: 1.3; }
  .fcard h4 button { all: unset; cursor: pointer; } .fcard h4 button:hover { text-decoration: underline; }
  .fnums { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px 10px; }
  .fnums div span { display: block; font-size: 11px; color: ${C.sub}; font-weight: 600; }
  .fnums div b { font-family: 'IBM Plex Mono', monospace; font-size: 14px; font-weight: 600; }
  .fnums div em { display: block; font-style: normal; font-size: 10.5px; color: ${C.sub}; }
  .fwarn { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
  .fwarn li { display: flex; gap: 7px; font-size: 12.5px; border-left: 2px solid; padding: 2px 0 2px 8px; }
  .fwarn-d { display: block; color: ${C.sub}; font-size: 12px; margin-top: 2px; }
  .factions { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-top: auto; }
  .fsample { font-family: 'IBM Plex Mono', monospace; font-size: 10px; font-weight: 700; letter-spacing: .06em; color: ${C.bg}; background: ${C.amber}; border-radius: 4px; padding: 2px 5px; }
  .fsec { margin: 22px 0 10px; display: flex; align-items: baseline; gap: 8px; }
  .fsec h2 { font-family: 'Space Grotesk', sans-serif; font-size: 17px; margin: 0; }
  .fsec span { color: ${C.sub}; font-size: 12.5px; }
  details.fmore > summary { cursor: pointer; color: ${C.sub}; font-size: 13.5px; font-weight: 600; margin: 18px 0 10px; }
  .ffilters { display: flex; gap: 8px; flex-wrap: wrap; align-items: flex-end; }
  .ffilters .fld { flex: 1 1 120px; min-width: 0; } .ffilters input, .ffilters select { width: 100%; }
  .fsheet-bg { position: fixed; inset: 0; background: rgba(0,0,0,.65); z-index: 60; display: flex; justify-content: center; align-items: flex-start; padding: 32px 16px; overflow-y: auto; }
  .fsheet { width: 100%; max-width: 560px; background: ${C.bg}; border: 1px solid ${C.line2}; border-radius: 16px; }
  .fsheet.wide { max-width: 760px; }
  .fsheet-head { position: sticky; top: 0; z-index: 1; display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 14px 16px; border-bottom: 1px solid ${C.line}; background: ${C.bg}; border-radius: 16px 16px 0 0; }
  .fsheet-head h3 { margin: 0; font-family: 'Space Grotesk', sans-serif; font-size: 16px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .fsheet-body { padding: 16px; }
  .fsheet-body section + section { margin-top: 18px; padding-top: 16px; border-top: 1px solid ${C.line}; }
  .fsheet-body h5 { margin: 0 0 10px; font-family: 'Space Grotesk', sans-serif; font-size: 14px; }
  .frow { display: flex; gap: 8px; flex-wrap: wrap; } .frow > * { flex: 1 1 120px; min-width: 0; }
  .fmath { width: 100%; font-size: 13px; } .fmath td { padding: 5px 0; border: 0; } .fmath td:last-child { text-align: right; font-family: 'IBM Plex Mono', monospace; }
  .fmath tr.tot td { border-top: 1px solid ${C.line2}; font-weight: 650; }
  textarea { width: 100%; resize: vertical; line-height: 1.45; }
  @media (max-width: 640px) {
    .fsheet-bg { padding: 0; } .fsheet, .fsheet.wide { max-width: none; min-height: 100%; border-radius: 0; border: 0; } .fsheet-head { border-radius: 0; }
    .fnums { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .fgrid { grid-template-columns: minmax(0, 1fr); }
    .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; } .tile { padding: 12px; } .tile .v { font-size: 21px; }
  }
`;
