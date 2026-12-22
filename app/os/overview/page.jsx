"use client";

import { useEffect, useState } from "react";

import { C, mono } from "@/lib/theme";

import { cents, LABEL, signed, STATES, when } from "../ui";

/* Overview: profit, money tied up in inventory, the pipeline and what
   needs attention. Profit counts only deals marked sold, with the money
   the user logged on them. */

const PIPE = ["watching", "analyzed", "contacted", "offer_sent", "negotiating", "won", "acquired", "reconditioning", "listed"];

function eventText(e) {
  if (e.type === "transition") return `${LABEL[e.payload?.from] || e.payload?.from} → ${LABEL[e.payload?.to] || e.payload?.to}`;
  return e.type.replace(/_/g, " ");
}

export default function Overview() {
  const [o, setO] = useState(null);
  useEffect(() => {
    fetch("/api/os/overview").then((r) => r.json()).then(setO).catch(() => setO({ error: true }));
  }, []);
  if (!o) return <div className="os-page muted" style={{ fontSize: 12 }}>Loading…</div>;
  if (o.error) return <div className="os-page muted">Couldn't load your overview — refresh to try again.</div>;

  const monthName = new Date().toLocaleString(undefined, { month: "long" });
  const empty = !Object.keys(o.pipeline).length;
  return (
    <div className="os-page">
      <div className="os-head">
        <div>
          <h1>Overview</h1>
          <p>Profit counts deals you've marked sold, using the money you logged on them.</p>
        </div>
        <a className="btn" href="/os/deals">Open deals</a>
      </div>

      <div className="tiles">
        <div className="tile">
          <div className="k">Profit · {monthName}</div>
          <div className="v" style={{ color: o.profit.month < 0 ? C.red : C.ink }}>{signed(o.profit.month)}</div>
          <div className="s">realized on sales this month</div>
        </div>
        <div className="tile">
          <div className="k">Profit · {new Date().getFullYear()}</div>
          <div className="v" style={{ color: o.profit.year < 0 ? C.red : C.ink }}>{signed(o.profit.year)}</div>
          <div className="s">{o.profit.soldYear} sold · {cents(o.profit.revenueYear)} in sales</div>
        </div>
        <div className="tile">
          <div className="k">Tied up in inventory</div>
          <div className="v">{cents(o.inventory.costBasis)}</div>
          <div className="s">{o.inventory.count} item{o.inventory.count === 1 ? "" : "s"} bought, not sold{o.inventory.listedValue ? ` · ${cents(o.inventory.listedValue)} listed` : ""}</div>
        </div>
        <div className="tile">
          <div className="k">Average days to sell</div>
          <div className="v">{o.avgDaysToSell ?? "—"}</div>
          <div className="s">from acquired to sold, this year</div>
        </div>
      </div>

      <section className="panel">
        <h2>Pipeline</h2>
        {empty ? (
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>No deals yet. Run an appraisal while signed in, or track a listing on the Deals page.</p>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(96px, 1fr))", gap: 8 }}>
            {PIPE.map((k) => {
              const p = o.pipeline[k] || { count: 0, askingCents: 0 };
              return (
                <a key={k} href="/os/deals" className="plain" style={{ background: C.surface2, border: `1px solid ${C.line2}`, borderRadius: 10, padding: "10px 11px", textDecoration: "none" }}>
                  <div style={{ fontSize: 11.5, color: C.sub, fontWeight: 600 }}>{STATES.find(([s]) => s === k)[1]}</div>
                  <div style={{ fontFamily: mono, fontSize: 20, fontWeight: 600, marginTop: 4 }}>{p.count}</div>
                  {p.askingCents > 0 && k !== "acquired" && k !== "reconditioning" && k !== "listed" && <div style={{ fontSize: 11, color: C.sub }}>{cents(p.askingCents)} asking</div>}
                </a>
              );
            })}
          </div>
        )}
      </section>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 14 }}>
        <section className="panel">
          <h2>Needs attention</h2>
          {!o.attention.length ? (
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>Nothing right now.</p>
          ) : (
            o.attention.map((a) => (
              <div key={a.id + a.why} style={{ padding: "8px 0", borderBottom: `1px solid ${C.line}` }}>
                <a className="plain" href={`/os/deals/${a.id}`} style={{ fontWeight: 600, fontSize: 13.5 }}>{a.title}</a>
                <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>{a.why}</div>
              </div>
            ))
          )}
        </section>
        <section className="panel">
          <h2>Recent activity</h2>
          {!o.recent.length ? (
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>No activity yet.</p>
          ) : (
            o.recent.map((e, i) => (
              <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "7px 0", borderBottom: `1px solid ${C.line}`, fontSize: 12.5 }}>
                <span style={{ minWidth: 0 }}>
                  <a className="plain" href={`/os/deals/${e.deal.id}`} style={{ fontWeight: 600 }}>{e.deal.title}</a>
                  <span className="muted"> · {eventText(e)}{e.actor !== "user" ? ` (${e.actor})` : ""}</span>
                </span>
                <span className="muted" style={{ whiteSpace: "nowrap" }}>{when(e.createdAt)}</span>
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
