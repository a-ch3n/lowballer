import { prisma } from "@/lib/db";

/* Shared SourceCache wrapper for every data source. A cached value is
   returned with its original fetchedAt, so the UI can show how old a number
   is. Failures (fn returns null) are not cached. DB errors fail open. */

export type Sourced<T> = T & { source: { name: string; url?: string; fetchedAt: string } };

export async function cached<T>(key: string, source: string, ttlMs: number, fn: () => Promise<T | null>): Promise<{ value: T; fetchedAt: string; cached: boolean } | null> {
  try {
    const hit = await prisma.sourceCache.findUnique({ where: { key } });
    if (hit && hit.expiresAt > new Date()) return { value: hit.payload as unknown as T, fetchedAt: hit.fetchedAt.toISOString(), cached: true };
  } catch (e) {
    console.error(`[${source}] cache read:`, e);
  }
  const value = await fn().catch((e) => {
    console.error(`[${source}] fetch failed:`, (e as Error).message);
    return null;
  });
  if (value == null) return null;
  const fetchedAt = new Date();
  try {
    const expiresAt = new Date(Date.now() + ttlMs);
    await prisma.sourceCache.upsert({
      where: { key },
      create: { key, source, payload: value as any, fetchedAt, expiresAt },
      update: { payload: value as any, fetchedAt, expiresAt },
    });
  } catch (e) {
    console.error(`[${source}] cache write:`, e);
  }
  return { value, fetchedAt: fetchedAt.toISOString(), cached: false };
}

export const DAY = 24 * 60 * 60 * 1000;

export async function getJson(url: string, init: RequestInit = {}, timeoutMs = 12_000): Promise<any> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`);
  return res.json();
}
