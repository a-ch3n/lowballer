import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { isPro } from "@/lib/entitlements";
import { claimPreview, refundPreview } from "@/lib/freePreview";
import { getResult, isResultId, markPaid } from "@/lib/lockedResults";
import { rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";

/**
 * POST /api/free-preview { resultId } → { paid: true } | 402 pro_required
 * Spends the account's free appraisal on a result run while signed out, so
 * signing in reveals it without running it again. Only for results with no
 * owner yet or owned by this account. Pro users never need this (they can
 * open any result), so it doesn't spend anything for them.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "auth" }, { status: 401 });
  const lim = await rateLimit(`free-preview-user:${user.id}`, { max: 10, windowMs: 60 * 60 * 1000 });
  if (!lim.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });

  const b = (await req.json().catch(() => null)) as { resultId?: unknown } | null;
  const id = typeof b?.resultId === "string" ? b.resultId : "";
  if (!isResultId(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const rec: any = await getResult(id);
  if (!rec || (rec.userId && rec.userId !== user.id)) {
    return NextResponse.json({ error: "not_found", detail: "That appraisal has expired — run it again." }, { status: 404 });
  }
  if (rec.paid || (await isPro(user))) return NextResponse.json({ paid: true });

  if (!(await claimPreview(user.id))) {
    return NextResponse.json({ error: "pro_required", detail: "You've used your free appraisal. Go Pro for unlimited appraisals." }, { status: 402 });
  }
  const done = await markPaid(id, { via: "free", userId: user.id }).catch((e: unknown) => {
    console.error("free preview unlock:", e);
    return null;
  });
  if (!done) {
    await refundPreview(user.id);
    return NextResponse.json({ error: "unavailable", detail: "Couldn't open that appraisal — try again." }, { status: 503 });
  }
  return NextResponse.json({ paid: true });
}
