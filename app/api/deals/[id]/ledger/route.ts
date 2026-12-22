import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isLedgerKind } from "@/lib/os/books";
import { rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";

async function own(userId: string, dealId: string) {
  return prisma.deal.findFirst({ where: { id: dealId, userId }, select: { id: true } });
}

/** POST /api/deals/:id/ledger { kind, amountCents, note?, occurredAt? } → { entry } */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "auth" }, { status: 401 });
  const lim = await rateLimit(`ledger-user:${user.id}`, { max: 300, windowMs: 60 * 60 * 1000 });
  if (!lim.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  if (!(await own(user.id, params.id))) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const b = (await req.json().catch(() => null)) as any;
  if (!isLedgerKind(b?.kind)) return NextResponse.json({ error: "bad_request", detail: "Pick what the money was for." }, { status: 400 });
  const amt = Math.round(Number(b?.amountCents));
  if (!Number.isFinite(amt) || amt <= 0 || amt >= 1e11) return NextResponse.json({ error: "bad_request", detail: "Enter an amount above $0." }, { status: 400 });
  let at = new Date();
  if (typeof b?.occurredAt === "string" && b.occurredAt) {
    const d = new Date(b.occurredAt);
    if (!isNaN(d.getTime()) && d.getTime() < Date.now() + 86_400_000 && d.getUTCFullYear() > 2000) at = d;
  }
  const entry = await prisma.ledgerEntry.create({
    data: { dealId: params.id, userId: user.id, kind: b.kind, amountCents: amt, note: typeof b?.note === "string" ? b.note.trim().slice(0, 200) || null : null, occurredAt: at },
    select: { id: true, kind: true, amountCents: true, note: true, occurredAt: true },
  });
  return NextResponse.json({ entry });
}

/** DELETE /api/deals/:id/ledger?entry=<id> */
export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "auth" }, { status: 401 });
  const entry = new URL(req.url).searchParams.get("entry") || "";
  const r = await prisma.ledgerEntry.deleteMany({ where: { id: entry, dealId: params.id, userId: user.id } });
  if (!r.count) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
