import { cookies, headers } from "next/headers";
import { sign, verify } from "@/lib/sign";
import { prisma } from "@/lib/db";

export const SESSION_COOKIE = "lb_sess";
const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  };
}

export async function createSessionCookieValue(userId) {
  const session = await prisma.session.create({
    data: { userId, expiresAt: new Date(Date.now() + SESSION_MAX_AGE * 1000) },
  });
  return sign(session.id);
}

/** The signed session value for this request: the web's `lb_sess` cookie,
 *  or — for the mobile app — `Authorization: Bearer <same signed value>`. */
export function sessionToken() {
  const cookie = cookies().get(SESSION_COOKIE)?.value;
  if (cookie) return cookie;
  const authz = headers().get("authorization") || "";
  return authz.toLowerCase().startsWith("bearer ") ? authz.slice(7).trim() : null;
}

/** Loads the session + user from the cookie or Bearer token, returns null
 *  if there's none, the signature is bad, or the session has expired. */
export async function getCurrentUser() {
  const raw = sessionToken();
  const sessionId = verify(raw);
  if (!sessionId) return null;

  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    include: { user: true },
  });
  if (!session || session.expiresAt < new Date()) return null;
  return session.user;
}
