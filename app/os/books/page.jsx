"use client";

import { useEffect, useState } from "react";

import { C } from "@/lib/theme";

import { cents, CHANNEL_LIST, signed, VERTICAL, when } from "../ui";

/* Books: realized profit and loss, booked in the month each deal sold,
   from the money logged on each deal. Export the ledger as CSV for a
   spreadsheet or an accountant. Not tax advice. */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CH = Object.fromEntries(CHANNEL_LIST.map((c) => [c.id, c.label]));
const pct = (r) => (r == null ? "—" : `${Math.round(r * 100)}%`);
const tone = (v) => (v < 0 ? C.red : C.ink);

export default function Books() {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [b, setB] = useState(null);
  useEffect(() => {
    setB(null);
    fetch(`/api/os/books?year=${year}`).then((r) => r.json()).then(setB).catch(() => setB({ error: true }));
  }, [year]);

  return (
    <div className="os-page">
      <div className="os-head">
        <div>
          <h1>Books</h1>
          <p>Profit and loss by the month each deal sold, from the money you logged.</p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year">
            {[thisYear, thisYear - 1, thisYear - 2].map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <a className="btn ghost" href={`/api/os/books?year=${year}&format=csv`} style={{ textDecoration: "none" }}>Download CSV</a>
        </div>
      </div>

      {!b ? (
        <p className="muted" style={{ fontSize: 12 }}>Loading…</p>
      ) : b.error ? (
        <p className="muted">Couldn't load the books — refresh to try again.</p>
      ) : (
        <>
          <div className="tiles">
            <div className="tile"><div className="k">Sales</div><div className="v">{cents(b.total.revenue)}</div><div className="s">{b.total.deals} deal{b.total.deals === 1 ? "" : "s"} sold</div></div>
            <div className="tile"><div className="k">Cost of goods</div><div className="v">{cents(b.total.cogs)}</div><div className="s">purchase, fees, parts, labor…</div></div>
            <div className="tile"><div className="k">Selling costs</div><div className="v">{cents(b.total.selling)}</div><div className="s">platform fees and shipping</div></div>
            <div className="tile"><div className="k">Profit</div><div className="v" style={{ color: tone(b.total.profit) }}>{signed(b.total.profit)}</div><div className="s">{b.total.revenue ? `${Math.round((b.total.profit / b.total.revenue) * 100)}% of sales` : "—"}</div></div>
          </div>
          {b.missingSale > 0 && (
            <p style={{ color: C.amber, fontSize: 12.5, margin: "0 0 12px" }}>
              {b.missingSale} sold deal{b.missingSale === 1 ? " has" : "s have"} no sale price logged, so {b.missingSale === 1 ? "it shows" : "they show"} as a loss. Add the sale on the deal page.
            </p>
          )}

          <section className="panel" style={{ padding: 0, overflowX: "auto" }}>
            <table>
              <thead><tr><th>Month</th><th className="num">Sold</th><th className="num">Sales</th><th className="num">Cost of goods</th><th className="num">Selling costs</th><th className="num">Profit</th></tr></thead>
              <tbody>
                {b.months.map((m) => (
                  <tr key={m.month} style={{ opacity: m.deals ? 1 : 0.55 }}>
                    <td>{MONTHS[m.month - 1]}</td>
                    <td className="num">{m.deals || "—"}</td>
                    <td className="num">{m.deals ? cents(m.revenue) : "—"}</td>
                    <td className="num">{m.deals ? cents(m.cogs) : "—"}</td>
                    <td className="num">{m.deals ? cents(m.selling) : "—"}</td>
                    <td className="num" style={{ color: m.deals ? tone(m.profit) : C.sub }}>{m.deals ? signed(m.profit) : "—"}</td>
                  </tr>
                ))}
                <tr style={{ fontWeight: 650 }}>
                  <td>Total</td><td className="num">{b.total.deals}</td><td className="num">{cents(b.total.revenue)}</td><td className="num">{cents(b.total.cogs)}</td><td className="num">{cents(b.total.selling)}</td>
                  <td className="num" style={{ color: tone(b.total.profit) }}>{signed(b.total.profit)}</td>
                </tr>
              </tbody>
            </table>
          </section>

          {Object.keys(b.byVertical).length > 1 && (
            <section className="panel" style={{ padding: 0, overflowX: "auto" }}>
              <table>
                <thead><tr><th>By type</th><th className="num">Sold</th><th className="num">Sales</th><th className="num">Profit</th><th className="num">Avg profit</th></tr></thead>
                <tbody>
                  {Object.entries(b.byVertical).map(([v, x]) => (
                    <tr key={v}><td>{VERTICAL[v] || v}</td><td className="num">{x.deals}</td><td className="num">{cents(x.revenue)}</td><td className="num" style={{ color: tone(x.profit) }}>{signed(x.profit)}</td><td className="num">{signed(Math.round(x.profit / x.deals))}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <section className="panel" style={{ padding: 0, overflowX: "auto" }}>
            <table>
              <thead><tr><th>Sold deals</th><th>Sold</th><th>On</th><th className="num">Days</th><th className="num">Cost</th><th className="num">Sale</th><th className="num">Profit</th><th className="num">ROI</th></tr></thead>
              <tbody>
                {!b.deals.length && <tr><td colSpan={8} className="muted">Nothing sold in {b.year} yet. Move a deal to Sold and log the sale price.</td></tr>}
                {b.deals.map((d) => (
                  <tr key={d.id}>
                    <td><a className="plain" href={`/os/deals/${d.id}`} style={{ fontWeight: 600 }}>{d.title}</a> <span className="muted" style={{ fontSize: 11.5 }}>{VERTICAL[d.vertical]}</span></td>
                    <td className="muted" style={{ whiteSpace: "nowrap" }}>{when(d.soldAt)}</td>
                    <td className="muted">{CH[d.channel] || "—"}</td>
                    <td className="num">{d.daysToSell ?? "—"}</td>
                    <td className="num">{cents(d.cogs + d.selling)}</td>
                    <td className="num">{cents(d.revenue)}</td>
                    <td className="num" style={{ color: tone(d.profit) }}>{signed(d.profit)}</td>
                    <td className="num">{pct(d.roi)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <p className="muted" style={{ fontSize: 11.5 }}>A record of what you logged, not tax advice — check with an accountant on how to report flipping income.</p>
        </>
      )}
    </div>
  );
}
