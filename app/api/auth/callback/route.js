import { NextResponse } from "next/server";
import crypto from "crypto";
import { prisma } from "@/lib/db";
import { createSessionCookieValue, sessionCookieOptions, SESSION_COOKIE } from "@/lib/auth";
import { takeChallenge, mintCode } from "@/lib/appLogin";

const APP_SCHEME = "lowballer";

export const runtime = "nodejs";

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

/**
 * GET /api/auth/callback?token=...
 * Verifies the login token, marks it used (atomically, so a link clicked
 * twice only ever succeeds once), creates a session, and redirects home.
 *
 * `&app=1` (a link requested by the mobile app): no cookie. The session is
 * parked behind a one-time code that the page hands to the app through
 * lowballer://auth?code=… — the app exchanges it with its PKCE verifier at
 * /api/auth/token. See lib/appLogin.js.
 */
export async function GET(req) {
  const base = process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:3000";
  const params = new URL(req.url).searchParams;
  const token = params.get("token");
  const app = params.get("app") === "1";
  if (!token) return app ? appPage(null) : NextResponse.redirect(`${base}/?auth=invalid`);

  const tokenHash = hashToken(token);
  const loginToken = await prisma.loginToken.findUnique({ where: { tokenHash } });
  if (!loginToken || loginToken.expiresAt < new Date()) {
    return app ? appPage(null) : NextResponse.redirect(`${base}/?auth=invalid`);
  }

  // Atomic claim: only succeeds if usedAt is still null, so concurrent or
  // repeated requests with the same token can't both pass.
  const claimed = await prisma.loginToken.updateMany({
    where: { id: loginToken.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  if (claimed.count === 0) return app ? appPage(null) : NextResponse.redirect(`${base}/?auth=invalid`);

  if (app) {
    const challenge = await takeChallenge(tokenHash);
    if (!challenge) return appPage(null);
    const session = await createSessionCookieValue(loginToken.userId);
    return appPage(await mintCode(session, challenge));
  }

  const cookieValue = await createSessionCookieValue(loginToken.userId);
  const res = NextResponse.redirect(`${base}/?auth=ok`);
  res.cookies.set(SESSION_COOKIE, cookieValue, sessionCookieOptions());
  return res;
}

/** The page an app sign-in link lands on: opens the app with the one-time
 *  code, or explains what to do (wrong device / expired link). */
function appPage(code) {
  const href = code ? `${APP_SCHEME}://auth?code=${encodeURIComponent(code)}` : null;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Lowballer sign-in</title><style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0A0B0D;color:#F5F7FA;font:16px/1.5 Inter,system-ui,sans-serif;padding:24px}
.c{max-width:380px;text-align:center}h1{font-size:24px;margin:0 0 10px}p{color:#8E96A3;margin:0 0 20px}
a.b{display:inline-block;background:#2E5BFF;color:#fff;text-decoration:none;font-weight:600;padding:14px 24px;border-radius:14px}
</style></head><body><div class="c">${
    href
      ? `<h1>Opening Lowballer…</h1><p>If the app doesn't open, tap below. Open this link on the phone where Lowballer is installed.</p><a class="b" href="${href}">Open Lowballer</a><script>location.href=${JSON.stringify(href)}</script>`
      : `<h1>That link didn't work</h1><p>It may have expired or already been used. Request a new sign-in link from the app.</p>`
  }</div></body></html>`;
  return new NextResponse(html, { status: code ? 200 : 400, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
