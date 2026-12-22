import crypto from "crypto";
import { Redis } from "@upstash/redis";

/* Stored results. A signed-out appraisal runs in full, but the result is
   kept here locked and the client only gets a teaser (verdict / score /
   counts) until the user signs in and spends their free appraisal on it
   (lib/freePreview.ts, /api/free-preview) or goes Pro. The details never
   reach the browser before that, so they can't be read from the page or
   network tab. ("paid" means unlocked, however it was unlocked.)

   Stored in Redis rather than Postgres: results are self-contained JSON,
   read by id, and unpaid ones should simply expire. Paid ones are kept for
   a year so the unlock link keeps working. */

const redis = Redis.fromEnv();
const UNPAID_TTL = 7 * 24 * 60 * 60;
const PAID_TTL = 365 * 24 * 60 * 60;
const MAX_INPUTS_CHARS = 20_000;
const key = (id) => `lb_result:${id}`;

export const isResultId = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{20,40}$/.test(id);

/** What a locked result shows — enough to see the run was real, none of
 *  the numbers that make it worth unlocking. */
export function buildTeaser(mode, r) {
  const len = (a) => (Array.isArray(a) ? a.length : 0);
  if (mode === "car") {
    return {
      verdict: r.verdict,
      deal_score: r.deal_score,
      flags: len(r.red_flags),
      highFlags: (r.red_flags || []).filter((f) => f.severity === "high").length,
      comps: len(r.market_value?.comps),
      repairs: len(r.repair_estimate?.items),
      checklist: len(r.inspection_checklist),
      photos: r.meta?.photos_analyzed || 0,
    };
  }
  if (mode === "salvage") return { comps: len(r.comps), repairs: len(r.repairs?.items) };
  return { comps: len(r.comps) };
}

/** The form fields the run was made from, so the page can rebuild the view
 *  after the Stripe redirect. Untrusted and only ever echoed back. */
function cleanInputs(raw) {
  if (!raw || typeof raw !== "object") return null;
  try {
    const s = JSON.stringify(raw);
    return s.length <= MAX_INPUTS_CHARS ? JSON.parse(s) : null;
  } catch {
    return null;
  }
}

/** Stores a result. Non-Pro results are saved locked (`paid: false`); Pro
 *  results are saved already paid, so every result has an id the page can
 *  reopen, share, compare and negotiate from. */
export async function saveResult({ mode, result, inputs, userId, paid = false, via = "pro" }) {
  const id = crypto.randomBytes(18).toString("base64url");
  const teaser = buildTeaser(mode, result);
  const now = Date.now();
  await redis.set(
    key(id),
    { mode, result, teaser, inputs: cleanInputs(inputs), userId: userId || null, paid, ...(paid ? { paidAt: now, via } : {}), createdAt: now },
    { ex: paid ? PAID_TTL : UNPAID_TTL }
  );
  return { id, teaser };
}

export async function getResult(id) {
  if (!isResultId(id)) return null;
  return (await redis.get(key(id))) || null;
}

/** Unlocks a result. Idempotent. `via`: "free" (free appraisal), or
 *  "stripe" for legacy $5 unlocks still arriving from the webhook. */
export async function markPaid(id, { sessionId, via, userId } = {}) {
  const rec = await getResult(id);
  if (!rec) return null;
  if (!rec.paid) {
    rec.paid = true;
    rec.paidAt = Date.now();
    rec.sessionId = sessionId || null;
    rec.via = via || (sessionId ? "stripe" : null);
    if (userId && !rec.userId) rec.userId = userId;
  }
  await redis.set(key(id), rec, { ex: PAID_TTL });
  // Mirror the unlock onto the Postgres Analysis (lib/os/deals), if any.
  const { recordUnlock } = await import("@/lib/os/deals");
  await recordUnlock(id, rec);
  return rec;
}
