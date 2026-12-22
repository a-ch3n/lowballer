import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { createWatchingDeals } from "@/lib/os/deals";
import { rateLimit } from "@/lib/rateLimit";
import { checkVin } from "@/lib/sources/nhtsa";

export const runtime = "nodejs";

/** Minimal RFC 4180 parser (quotes, escaped quotes, CRLF). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const HEAD: Record<string, string[]> = {
  title: ["title", "name", "item", "listing", "description"],
  url: ["url", "link", "listing url", "href"],
  asking: ["asking", "price", "ask", "asking price", "list price"],
  vertical: ["type", "vertical", "category", "mode"],
  location: ["location", "city", "where"],
  vin: ["vin"],
};

/** POST /api/intake/csv { csv } — columns (any order, header row required):
 *  title, url, asking, type (car | salvage | item), location, vin.
 *  Lines that are only a URL also work. Max 200 rows → Watching deals. */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "auth" }, { status: 401 });
  const lim = await rateLimit(`csv-user:${user.id}`, { max: 10, windowMs: 60 * 60 * 1000 });
  if (!lim.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const b = (await req.json().catch(() => null)) as any;
  const csv = typeof b?.csv === "string" ? b.csv.slice(0, 500_000) : "";
  const rows = parseCsv(csv);
  if (!rows.length) return NextResponse.json({ error: "bad_request", detail: "That file is empty." }, { status: 400 });

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (k: string) => header.findIndex((h) => HEAD[k].includes(h));
  const hasHeader = ["title", "url", "asking"].some((k) => col(k) > -1);
  const idx = { title: col("title"), url: col("url"), asking: col("asking"), vertical: col("vertical"), location: col("location"), vin: col("vin") };
  const body = hasHeader ? rows.slice(1) : rows;

  const items = [];
  const skipped: number[] = [];
  for (const [n, r] of body.slice(0, 200).entries()) {
    const get = (i: number) => (i > -1 ? String(r[i] ?? "").trim() : "");
    let url = hasHeader ? get(idx.url) : (r.find((c) => /^https?:\/\//i.test(c.trim())) || "").trim();
    try {
      if (url) url = new URL(url).toString();
    } catch {
      url = "";
    }
    const title = (hasHeader ? get(idx.title) : "") || (url ? new URL(url).hostname.replace(/^www\./, "") + " listing" : "");
    if (!title && !url) { skipped.push(n + (hasHeader ? 2 : 1)); continue; }
    const asking = Number(get(idx.asking).replace(/[^0-9.]/g, ""));
    const v = get(idx.vertical).toLowerCase();
    const vin = get(idx.vin);
    const vc = vin ? checkVin(vin) : null;
    items.push({
      title,
      url: url || null,
      askingCents: asking > 0 ? Math.round(asking * 100) : null,
      vertical: v.startsWith("salv") || v.includes("copart") ? "salvage" : v.startsWith("car") || v.startsWith("vehicle") || (vc?.ok ?? false) ? "car" : "goods",
      locationText: get(idx.location) || null,
      vin: vc?.ok ? vc.vin : null,
    });
  }
  const ids = await createWatchingDeals(user.id, items, "csv");
  return NextResponse.json({ created: ids.length, rows: body.length, duplicates: items.length - ids.length, skipped, truncated: body.length > 200 });
}
