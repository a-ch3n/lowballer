import crypto from "crypto";

import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { createWatchingDeals } from "@/lib/os/deals";
import { findListings, inboundEnabled, senderAllowed } from "@/lib/os/inbound";

export const runtime = "nodejs";

const safeEq = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/**
 * POST /api/intake/email — Postmark inbound webhook. Configure Postmark to
 * post to https://lowballer:<INBOUND_WEBHOOK_SECRET>@<host>/api/intake/email
 * (basic auth). The "+token" part of the recipient (Postmark's MailboxHash)
 * picks the user. Always 200 for a well-authenticated request, so Postmark
 * doesn't retry mail we chose to ignore.
 */
export async function POST(req: Request) {
  if (!inboundEnabled()) return new Response("Not found", { status: 404 });
  const auth = req.headers.get("authorization") || "";
  const pass = auth.startsWith("Basic ") ? Buffer.from(auth.slice(6), "base64").toString().split(":").slice(1).join(":") : "";
  if (!pass || !safeEq(pass, process.env.INBOUND_WEBHOOK_SECRET || "")) return new Response("Unauthorized", { status: 401 });

  const m = (await req.json().catch(() => null)) as any;
  if (!m) return NextResponse.json({ ok: false, reason: "bad_payload" });
  const token = String(m.MailboxHash || "").trim().toLowerCase() || String((m.ToFull || []).map((t: any) => t?.MailboxHash).find(Boolean) || "").toLowerCase();
  if (!token) return NextResponse.json({ ok: true, ignored: "no_token" });
  const user = await prisma.user.findUnique({ where: { inboundToken: token }, select: { id: true, email: true } });
  if (!user) return NextResponse.json({ ok: true, ignored: "unknown_token" });

  const from = String(m.FromFull?.Email || m.From || "").replace(/.*<([^>]+)>.*/, "$1").slice(0, 200);
  const subject = String(m.Subject || "").slice(0, 200);
  if (!senderAllowed(from, user.email)) {
    await prisma.inboundMessage.create({ data: { userId: user.id, fromEmail: from, subject, status: "ignored_sender" } });
    return NextResponse.json({ ok: true, ignored: "sender" });
  }
  const found = findListings(subject, String(m.TextBody || "").slice(0, 200_000), String(m.HtmlBody || "").slice(0, 400_000));
  const dealIds = found.length
    ? await createWatchingDeals(user.id, found.map((f) => ({ title: f.title, url: f.url, askingCents: f.askingCents, vertical: f.vertical })), "email", { from, subject })
    : [];
  await prisma.inboundMessage.create({ data: { userId: user.id, fromEmail: from, subject, status: found.length ? "parsed" : "no_listings", dealIds } });
  return NextResponse.json({ ok: true, created: dealIds.length, found: found.length });
}
