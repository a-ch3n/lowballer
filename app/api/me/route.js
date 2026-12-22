import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { isPro } from "@/lib/entitlements";
import { FREE_PREVIEWS, previewsLeft } from "@/lib/freePreview";
import { linkScanAccess } from "@/lib/listingFetch";

export const runtime = "nodejs";

/** GET /api/me -> { email, pro, configured, linkScan, freePreviews: { total, left } }
 *  One free full appraisal per account, then Pro (lib/freePreview.ts).
 *  Signed out, `left` is what they'll get once they sign in. `linkScan` is
 *  "on" | "pro_only" | "off" — see lib/listingFetch.js. */
export async function GET() {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ email: null, pro: false, configured: false, linkScan: "off", freePreviews: { total: FREE_PREVIEWS, left: FREE_PREVIEWS } });
  }
  const user = await getCurrentUser();
  const pro = await isPro(user);
  return NextResponse.json({
    email: user?.email ?? null,
    pro,
    configured: true,
    linkScan: linkScanAccess(user, pro),
    freePreviews: { total: FREE_PREVIEWS, left: pro ? 0 : previewsLeft(user) },
  });
}
