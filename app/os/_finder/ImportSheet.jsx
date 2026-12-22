"use client";

import { useState } from "react";

import { parsePasted } from "@/lib/finder/parse";
import { CATEGORIES } from "@/lib/finder/settings";
import { C } from "@/lib/theme";

import { api, dollarsIn, Sheet, toDollarField } from "./shared";

/* Quick import: paste the link and the listing's text, check the fields,
   save. Nothing here loads the Facebook page — only what you paste is used. */

const EMPTY = { url: "", title: "", asking: "", category: "", location: "", condition: "", description: "" };

export function ImportSheet({ onSaved, onOpenExisting, onClose }) {
  const [paste, setPaste] = useState("");
  const [f, setF] = useState(EMPTY);
  const [filled, setFilled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  function fill(text = paste) {
    const p = parsePasted(text);
    setF((cur) => ({
      ...cur,
      title: p.title || cur.title,
      asking: p.priceCents != null ? toDollarField(p.priceCents) : cur.asking,
      category: p.category || cur.category,
      location: p.location || cur.location,
      condition: p.condition || cur.condition,
      description: p.description || cur.description,
    }));
    setFilled(true);
  }

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await api("/api/finder/listings", {
        method: "POST",
        body: { url: f.url, title: f.title, askingCents: dollarsIn(f.asking), category: f.category || null, location: f.location, condition: f.condition, description: f.description },
      });
      onSaved(r.deal);
    } catch (e2) {
      setErr({ text: e2.message, dup: e2.data?.error === "duplicate" ? e2.data : null });
      setBusy(false);
    }
  }

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Sheet title="Import a listing" onClose={onClose} wide>
      <form onSubmit={save} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <label className="fld">
          <span>Listing link</span>
          <input value={f.url} onChange={set("url")} placeholder="https://www.facebook.com/marketplace/item/…" inputMode="url" autoFocus />
          <em>Used to spot duplicates and to open the listing later. The page itself is never loaded.</em>
        </label>
        <label className="fld">
          <span>Paste the listing text</span>
          <textarea
            rows={6}
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            onPaste={(e) => {
              const t = e.clipboardData.getData("text");
              if (t) setTimeout(() => fill(paste ? `${paste}\n${t}` : t), 0);
            }}
            placeholder={"Select the title, price and description on the listing, copy, and paste here.\n\nHerman Miller Aeron chair\n$350\nListed 2 days ago in Austin, TX\n…"}
          />
        </label>
        <div>
          <button type="button" className="btn ghost sm" onClick={() => fill()} disabled={!paste.trim()}>Fill in from pasted text</button>
          {filled && <span className="muted" style={{ fontSize: 12, marginLeft: 8 }}>Filled in what it could — check each field below.</span>}
        </div>

        <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
          <label className="fld"><span>Title</span><input required value={f.title} onChange={set("title")} placeholder="What is it?" /></label>
          <div className="frow">
            <label className="fld"><span>Asking price $</span><input inputMode="decimal" value={f.asking} onChange={set("asking")} placeholder="0 for free" /></label>
            <label className="fld"><span>Category</span>
              <select value={f.category} onChange={set("category")}>
                <option value="">Uncategorized</option>
                {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </label>
          </div>
          <div className="frow">
            <label className="fld"><span>Location</span><input value={f.location} onChange={set("location")} /></label>
            <label className="fld"><span>Condition</span><input value={f.condition} onChange={set("condition")} placeholder="Used - good" /></label>
          </div>
          <label className="fld"><span>Description</span><textarea rows={4} value={f.description} onChange={set("description")} /></label>
        </div>

        {err && (
          <div role="alert" style={{ color: C.amber, fontSize: 13 }}>
            {err.text}{" "}
            {err.dup && !err.dup.archived && <button type="button" className="mini" onClick={() => onOpenExisting(err.dup.dealId)}>Open “{String(err.dup.title).slice(0, 40)}”</button>}
            {err.dup?.archived && (
              <button
                type="button"
                className="mini"
                onClick={async () => {
                  try {
                    const r = await api(`/api/finder/listings/${err.dup.dealId}`, { method: "PATCH", body: { archived: false } });
                    onSaved(r.deal);
                  } catch (e3) {
                    setErr({ text: e3.message });
                  }
                }}
              >
                Restore it
              </button>
            )}
          </div>
        )}
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn" type="submit" disabled={busy || !f.title.trim()}>{busy ? "Saving…" : "Save listing"}</button>
          <button className="btn ghost" type="button" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Sheet>
  );
}
