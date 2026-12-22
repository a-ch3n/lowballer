import { NextResponse } from "next/server";

import { clientKey, rateLimit } from "@/lib/rateLimit";
import { checkVin, complaints, decodeVin, recalls } from "@/lib/sources/nhtsa";

export const runtime = "nodejs";

/** GET /api/vin/:vin → { vin (decode), recalls, complaints } from NHTSA (free
 *  public data, cached). Used to prefill the car form and on deal pages. */
export async function GET(req: Request, { params }: { params: { vin: string } }) {
  const lim = await rateLimit(`vin-ip:${clientKey(req)}`, { max: 30, windowMs: 15 * 60 * 1000 });
  if (!lim.ok) return NextResponse.json({ error: "rate_limited", detail: "Too many VIN lookups — try again in a bit." }, { status: 429 });
  const c = checkVin(params.vin);
  if (!c.ok) return NextResponse.json({ error: "bad_vin", detail: c.error }, { status: 400 });
  const vin = await decodeVin(c.vin);
  if (!vin) return NextResponse.json({ error: "decode_failed", detail: "NHTSA couldn't decode that VIN right now. Check it and try again." }, { status: 502 });
  const v = vin.year && vin.make && vin.model ? { year: vin.year, make: vin.make, model: vin.model } : null;
  const [rc, cp] = v ? await Promise.all([recalls(v), complaints(v)]) : [null, null];
  return NextResponse.json({ vin, recalls: rc, complaints: cp });
}
