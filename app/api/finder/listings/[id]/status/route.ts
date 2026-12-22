import { body, withUser } from "@/lib/finder/respond";
import { setStatus } from "@/lib/finder/server";

export const runtime = "nodejs";

/** { status, buyCents?, sellCents?, feesCents?, listPriceCents?, channel? } */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  return withUser(async (u) => setStatus(u.id, params.id, await body(req)));
}
