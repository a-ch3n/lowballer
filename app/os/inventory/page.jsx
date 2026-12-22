"use client";

import { useEffect, useState } from "react";

import { C } from "@/lib/theme";

import { cents, CHANNEL_LIST, LABEL, MoveDialog, signed, VERTICAL } from "../ui";

/* Inventory: everything bought and not sold yet — what's in it, how long
   it's been sitting, what it's listed for and what it would clear. */

const CH = Object.fromEntries(CHANNEL_LIST.map((c) => [c.id, c.label]));

export default function Inventory() {
  const [items, setItems] = useState(null);
  const [moving, setMoving] = useState(null);
  const load = () => fetch("/api/os/inventory").then((r) => r.json()).then((j) => setItems(j.items || [])).catch(() => setItems([]));
  useEffect(() => { load(); }, []);

  const tied = (items || []).reduce((a, i) => a + i.costBasis, 0);
  return (
    <div className="os-page">
      <div className="os-head">
        <div>
          <h1>Inventory</h1>
          <p>Bought, not sold yet. {items ? `${items.length} item${items.length === 1 ? "" : "s"} · ${cents(tied)} in them` : ""}</p>
        </div>
      </div>
      {items === null ? (
        <p className="muted" style={{ fontSize: 12 }}>Loading…</p>
      ) : !items.length ? (
        <div className="panel muted" style={{ fontSize: 13.5 }}>
          Nothing in inventory. When you buy something, move its deal to <b style={{ color: C.ink }}>Acquired</b> and log what you paid — it shows up here until it sells.
        </div>
      ) : (
        <div className="panel" style={{ padding: 0, overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Item</th><th>Stage</th><th className="num">In it</th><th className="num">Days held</th><th>Recon</th><th className="num">Listed at</th><th className="num">Would clear</th><th />
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td>
                    <a className="plain" href={`/os/deals/${i.id}`} style={{ fontWeight: 600 }}>{i.title}</a>
                    <div className="muted" style={{ fontSize: 11.5 }}>{VERTICAL[i.vertical]}{i.entries === 0 ? " · no costs logged" : ""}</div>
                  </td>
                  <td>{LABEL[i.state]}{i.state === "listed" && i.daysListed != null ? <div className="muted" style={{ fontSize: 11.5 }}>{i.daysListed}d on {CH[i.listedOn] || "—"}</div> : null}</td>
                  <td className="num">{cents(i.costBasis)}</td>
                  <td className="num" style={{ color: (i.daysHeld ?? 0) >= 45 ? C.amber : C.ink }}>{i.daysHeld ?? "—"}</td>
                  <td className="muted" style={{ fontSize: 12 }}>{i.recon.total ? `${i.recon.done}/${i.recon.total} done` : "—"}</td>
                  <td className="num">{cents(i.listPriceCents)}</td>
                  <td className="num" style={{ color: i.estimate ? (i.estimate.profitCents < 0 ? C.red : C.green) : C.sub }} title={i.estimate ? `After ${cents(i.estimate.feeCents)} in platform fees` : ""}>
                    {i.estimate ? signed(i.estimate.profitCents) : "—"}
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {i.state !== "listed" && <button className="mini" onClick={() => setMoving({ deal: i, to: "listed" })}>List</button>}{" "}
                    {i.state === "listed" && <button className="mini" onClick={() => setMoving({ deal: i, to: "sold" })}>Sold</button>}{" "}
                    <a className="mini" href={`/os/deals/${i.id}#money`} style={{ textDecoration: "none" }}>+ Cost</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted" style={{ fontSize: 12, padding: "10px 12px", margin: 0 }}>“Would clear” is profit if it sells at the list price, after that platform's fees (estimated from its published fee table).</p>
        </div>
      )}
      {moving && <MoveDialog deal={moving.deal} to={moving.to} onCancel={() => setMoving(null)} onDone={() => { setMoving(null); load(); }} />}
    </div>
  );
}
