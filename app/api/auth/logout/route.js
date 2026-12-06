import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { verify } from "@/lib/sign";
import { SESSION_COOKIE, sessionCookieOptions, sessionToken } from "@/lib/auth";

export const runtime = "nodejs";

/** Ends the session (cookie on the web, Bearer token from the app) by
 *  deleting it server-side, then clears the cookie. */
export async function POST() {
  const raw = sessionToken();
  const sessionId = verify(raw);
  if (sessionId) {
    await prisma.session.deleteMany({ where: { id: sessionId } });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions(), maxAge: 0 });
  return res;
}
