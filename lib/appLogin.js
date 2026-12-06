import crypto from "crypto";
import { Redis } from "@upstash/redis";

/* Magic-link sign-in for the mobile app, PKCE-style.

   The app makes a random `verifier` and sends only its SHA-256 `challenge`
   with the login request. The emailed link opens the callback, which —
   instead of setting a cookie — mints a one-time `code` and hands it to the
   app through its deep link (lowballer://auth?code=…). The app trades code +
   verifier for a session token at /api/auth/token.

   A custom URL scheme can be claimed by another app, so the code alone is
   worthless: without the verifier (which never left the phone) it can't be
   exchanged. Codes live 5 minutes and work once. Kept in Redis — short-lived
   state, no schema change. */

const redis = Redis.fromEnv();
const LOGIN_TTL = 15 * 60; // matches the LoginToken lifetime
const CODE_TTL = 5 * 60;
const challengeKey = (tokenHash) => `lb_applogin:${tokenHash}`;
const codeKey = (code) => `lb_appcode:${code}`;

export const isChallenge = (c) => typeof c === "string" && /^[A-Za-z0-9_-]{43}$/.test(c); // base64url SHA-256
const b64url = (buf) => Buffer.from(buf).toString("base64url");

export async function saveChallenge(tokenHash, challenge) {
  await redis.set(challengeKey(tokenHash), challenge, { ex: LOGIN_TTL });
}

/** The challenge stored for a login token, removed as it's read (single use). */
export async function takeChallenge(tokenHash) {
  return (await redis.getdel(challengeKey(tokenHash))) || null;
}

export async function mintCode(session, challenge) {
  const code = b64url(crypto.randomBytes(24));
  await redis.set(codeKey(code), { session, challenge }, { ex: CODE_TTL });
  return code;
}

/** Trades code + verifier for the session token, or null. The code is
 *  consumed either way, so it can't be brute-forced against verifiers. */
export async function redeemCode(code, verifier) {
  if (typeof code !== "string" || !/^[A-Za-z0-9_-]{20,64}$/.test(code)) return null;
  if (typeof verifier !== "string" || verifier.length < 43 || verifier.length > 128) return null;
  const rec = await redis.getdel(codeKey(code));
  if (!rec?.session || !rec?.challenge) return null;
  const expected = Buffer.from(rec.challenge);
  const actual = Buffer.from(b64url(crypto.createHash("sha256").update(verifier).digest()));
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
  return rec.session;
}
