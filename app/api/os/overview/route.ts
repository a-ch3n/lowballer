import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { overview } from "@/lib/os/books";

export const runtime = "nodejs";

/** GET /api/os/overview — see lib/os/books.ts. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "auth" }, { status: 401 });
  return NextResponse.json(await overview(user.id));
}
