import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { books, ledgerCsv } from "@/lib/os/books";

export const runtime = "nodejs";

/** GET /api/os/books?year=2026 → P&L by sale month, by vertical, per deal.
 *  ?format=csv → every ledger entry for that year as a CSV download. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "auth" }, { status: 401 });
  const q = new URL(req.url).searchParams;
  const y = Number(q.get("year"));
  const year = Number.isInteger(y) && y > 2000 && y < 2100 ? y : new Date().getUTCFullYear();
  if (q.get("format") === "csv") {
    return new Response(await ledgerCsv(user.id, year), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="lowballer-ledger-${year}.csv"`, "cache-control": "no-store" },
    });
  }
  return NextResponse.json(await books(user.id, year));
}
