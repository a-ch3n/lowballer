import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";

/** Shared plumbing for the Finder routes: signed-in user or 401, results or
 *  their error as JSON, and a generic 500 that never leaks details. */
export async function withUser(fn: (user: { id: string; email: string }) => Promise<any>) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized", detail: "Sign in to use the Finder." }, { status: 401 });
  try {
    const r = await fn(user);
    if (r instanceof NextResponse) return r;
    if (r && r.ok === false) {
      const { ok: _ok, http, ...body } = r;
      return NextResponse.json(body, { status: http || 400 });
    }
    return NextResponse.json(r);
  } catch (e) {
    console.error("[finder]", e);
    return NextResponse.json({ error: "server_error", detail: "Something went wrong — try again." }, { status: 500 });
  }
}

export const body = (req: Request) => req.json().catch(() => ({}));
