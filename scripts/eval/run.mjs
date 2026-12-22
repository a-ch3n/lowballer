#!/usr/bin/env node
/* Provider eval (ARCHITECTURE-OS.md §3.4). Runs every case in cases.json
   through each provider via the dev server's /api/dev/eval endpoint and
   writes a comparison to scripts/eval/report-<date>.json.

   Usage (dev server running, EVAL_SECRET set in .env.local):
     EVAL_SECRET=... node scripts/eval/run.mjs [--providers anthropic,qwen] [--only id1,id2] [--base http://localhost:3000]

   Every case is a real AI call with web search — this costs money. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : def;
};
const base = arg("base", "http://localhost:3000");
const providers = arg("providers", "anthropic,qwen").split(",");
const only = arg("only", "");
const secret = process.env.EVAL_SECRET;
if (!secret) {
  console.error("Set EVAL_SECRET (same value as the dev server's).");
  process.exit(1);
}

const { cases } = JSON.parse(fs.readFileSync(path.join(dir, "cases.json"), "utf8"));
const picked = only ? cases.filter((c) => only.split(",").includes(c.id)) : cases;

const rows = [];
for (const c of picked) {
  for (const provider of providers) {
    process.stdout.write(`${c.id} · ${provider} … `);
    let r;
    try {
      const res = await fetch(`${base}/api/dev/eval`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-eval-secret": secret },
        body: JSON.stringify({ provider, mode: c.mode, listing: c.listing }),
      });
      r = await res.json();
    } catch (e) {
      r = { ok: false, error: String(e) };
    }
    const inRange = r.ok && c.expectMid && r.mid != null ? r.mid >= c.expectMid[0] && r.mid <= c.expectMid[1] : null;
    const errPct = r.ok && c.soldPrice && r.mid ? Math.abs(r.mid - c.soldPrice) / c.soldPrice : null;
    rows.push({ id: c.id, mode: c.mode, provider, ...r, inRange, errPct });
    const cost = ((r.usage?.costMicros || 0) / 1e6).toFixed(3);
    console.log(r.ok ? `${r.ms}ms mid=${r.mid} comps=${r.comps} $${cost}${inRange === false ? " OUT OF RANGE" : ""}` : `FAILED ${JSON.stringify(r.error)}`);
  }
}

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const summary = {};
for (const p of providers) {
  const rs = rows.filter((r) => r.provider === p);
  const ok = rs.filter((r) => r.ok);
  summary[p] = {
    runs: rs.length,
    succeeded: ok.length,
    schemaPassFirstTry: ok.filter((r) => r.schemaPass).length,
    midInExpectedRange: `${ok.filter((r) => r.inRange).length}/${ok.filter((r) => r.inRange !== null).length}`,
    meanErrorVsSold: avg(ok.map((r) => r.errPct).filter((x) => x != null)),
    avgComps: avg(ok.map((r) => r.comps || 0)),
    avgMs: avg(ok.map((r) => r.ms)),
    avgCostUsd: avg(ok.map((r) => (r.usage?.costMicros || 0) / 1e6)),
  };
}
console.table(summary);
const out = path.join(dir, `report-${new Date().toISOString().slice(0, 10)}.json`);
fs.writeFileSync(out, JSON.stringify({ base, at: new Date().toISOString(), summary, rows }, null, 2));
console.log(`Report: ${out}`);
