import crypto from "crypto";

import { prisma } from "@/lib/db";

/* Web search behind one interface, picked by SEARCH_PROVIDER:
     tavily  — default; results shaped for LLMs, 1,000 free credits/month
     brave   — independent index
     serper  — Google results, cheapest per call
     native  — no adapter: Anthropic's own web_search tool (lib/ai/providers/anthropic.ts)
   The model calls this through a `web_search` tool, so every provider —
   Claude or Qwen — returns the same URL list, which the vehicle analysis
   needs to verify that cited comps really came from search. Results are
   cached 24h in SourceCache. */

export type SearchResult = { title: string; url: string; snippet: string; publishedAt: string | null };
export type SearchProvider = "tavily" | "brave" | "serper" | "native";

const TTL_MS = 24 * 60 * 60 * 1000;

export function searchProvider(): SearchProvider {
  const p = (process.env.SEARCH_PROVIDER || "").trim().toLowerCase();
  if (p === "tavily" || p === "brave" || p === "serper" || p === "native") return p;
  return process.env.TAVILY_API_KEY ? "tavily" : "native";
}

/** True when an adapter (not Anthropic's native tool) can run searches. */
export function adapterAvailable(p: SearchProvider = searchProvider()): boolean {
  if (p === "tavily") return !!process.env.TAVILY_API_KEY;
  if (p === "brave") return !!process.env.BRAVE_API_KEY;
  if (p === "serper") return !!process.env.SERPER_API_KEY;
  return false;
}

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");

async function tavily(query: string, max: number): Promise<SearchResult[]> {
  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${process.env.TAVILY_API_KEY}` },
    body: JSON.stringify({ query, max_results: max, search_depth: "basic" }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`tavily ${res.status}`);
  const d = (await res.json()) as { results?: any[] };
  return (d.results || []).map((r) => ({ title: clip(r.title, 200), url: String(r.url), snippet: clip(r.content, 600), publishedAt: r.published_date ?? null }));
}

async function brave(query: string, max: number): Promise<SearchResult[]> {
  const res = await fetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${max}`, {
    headers: { accept: "application/json", "x-subscription-token": process.env.BRAVE_API_KEY || "" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`brave ${res.status}`);
  const d = (await res.json()) as { web?: { results?: any[] } };
  return (d.web?.results || []).map((r) => ({ title: clip(r.title, 200), url: String(r.url), snippet: clip(r.description, 600), publishedAt: r.page_age ?? null }));
}

async function serper(query: string, max: number): Promise<SearchResult[]> {
  const res = await fetch("https://google.serper.dev/search", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": process.env.SERPER_API_KEY || "" },
    body: JSON.stringify({ q: query, num: max }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`serper ${res.status}`);
  const d = (await res.json()) as { organic?: any[] };
  return (d.organic || []).map((r) => ({ title: clip(r.title, 200), url: String(r.link), snippet: clip(r.snippet, 600), publishedAt: r.date ?? null }));
}

/** Runs one search through the configured adapter, with a 24h cache.
 *  { results, cached, provider } — results is [] (never throws) on failure. */
export async function webSearch(query: string, { max = 6 } = {}): Promise<{ results: SearchResult[]; cached: boolean; provider: SearchProvider }> {
  const provider = searchProvider();
  const q = query.trim().slice(0, 400);
  if (!q || !adapterAvailable(provider)) return { results: [], cached: false, provider };

  const key = `search:${provider}:${crypto.createHash("sha256").update(`${max}|${q.toLowerCase()}`).digest("hex")}`;
  try {
    const hit = await prisma.sourceCache.findUnique({ where: { key } });
    if (hit && hit.expiresAt > new Date()) return { results: hit.payload as unknown as SearchResult[], cached: true, provider };
  } catch (e) {
    console.error("search cache read:", e);
  }

  let results: SearchResult[] = [];
  try {
    results = provider === "tavily" ? await tavily(q, max) : provider === "brave" ? await brave(q, max) : await serper(q, max);
  } catch (e) {
    console.error("web search failed:", (e as Error).message);
    return { results: [], cached: false, provider };
  }
  results = results.filter((r) => /^https?:\/\//.test(r.url));
  try {
    const expiresAt = new Date(Date.now() + TTL_MS);
    await prisma.sourceCache.upsert({
      where: { key },
      create: { key, source: provider, payload: results as any, expiresAt },
      update: { payload: results as any, fetchedAt: new Date(), expiresAt },
    });
  } catch (e) {
    console.error("search cache write:", e);
  }
  return { results, cached: false, provider };
}
