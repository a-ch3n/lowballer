import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { verify } from "@/lib/sign";
import { rateLimit, clientKey } from "@/lib/rateLimit";
import { redeemCode } from "@/lib/appLogin";

export const runtime = "nodejs";

/**
 * POST /api/auth/token { code, verifier } -> { session, email }
 * The mobile app's half of magic-link sign-in: trades the one-time code
 * from lowballer://auth?code=… plus its PKCE verifier for a session token,
 * which it then sends as `Authorization: Bearer <session>`. The code is
 * consumed on the first attempt, right or wrong.
 */
export async function POST(req) {
  const rl = await rateLimit(`auth-token:${clientKey(req)}`, { max: 20, windowMs: 15 * 60 * 1000 });
  if (!rl.ok) return NextResponse.json({ error: "rate_limited", detail: "Too many attempts. Try again in a few minutes." }, { status: 429 });

  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const session = await redeemCode(body?.code, body?.verifier);
  if (!session) {
    return NextResponse.json({ error: "invalid_code", detail: "That sign-in link expired or was already used. Request a new one." }, { status: 400 });
  }
  const rec = await prisma.session.findUnique({ where: { id: verify(session) || "" }, include: { user: true } });
  return NextResponse.json({ session, email: rec?.user?.email ?? null });
}
