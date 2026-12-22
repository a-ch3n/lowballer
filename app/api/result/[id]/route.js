import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { isPro } from "@/lib/entitlements";
import { getResult, isResultId } from "@/lib/lockedResults";
import { computeDeal } from "@/lib/dealMath";

export const runtime = "nodejs";

/**
 * GET /api/result/:id
 *  -> unlocked: { paid: true, mode, result, inputs, deal }   (deal: lib/dealMath.js)
 *  -> locked:   { locked: true, mode, teaser, inputs }
 *
 * The full result only leaves the server once it's unlocked (Pro run, free
 * appraisal, or a legacy $5 unlock) — or for a Pro subscriber.
 */
export async function GET(req, { params }) {
  const id = params?.id;
  if (!isResultId(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const rec = await getResult(id);
  if (!rec) return NextResponse.json({ error: "not_found", detail: "That appraisal has expired — run it again." }, { status: 404 });

  const pro = rec.paid ? false : await isPro(await getCurrentUser());
  if (rec.paid || pro) {
    return NextResponse.json({ paid: true, mode: rec.mode, result: rec.result, inputs: rec.inputs, deal: computeDeal(rec.mode, rec.result, rec.inputs || {}) });
  }
  return NextResponse.json({ locked: true, mode: rec.mode, teaser: rec.teaser, inputs: rec.inputs });
}
