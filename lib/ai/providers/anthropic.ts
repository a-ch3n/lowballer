import { searchedSources, searchedUrls, responseText } from "@/lib/anthropic";
import { adapterAvailable, searchProvider, webSearch } from "@/lib/search";

import type { Msg, Provider, RawCompletion } from "../types";

/* Anthropic Messages API. Search uses Anthropic's native web_search tool
   (today's behavior) unless SEARCH_PROVIDER names an adapter, in which case
   the model gets our own `web_search` function tool. */

const toWire = (messages: Msg[]) =>
  messages.map((m) => ({
    role: m.role,
    content:
      typeof m.content === "string"
        ? m.content
        : m.content.map((p) =>
            p.type === "text" ? { type: "text", text: p.text } : { type: "image", source: { type: "base64", media_type: p.mediaType, data: p.data } }
          ),
  }));

async function post(payload: Record<string, unknown>) {
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY || "",
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify(payload),
    });
    return { ok: res.ok, status: res.status, data: (await res.json().catch(() => null)) as any };
  } catch (e) {
    console.error("Anthropic request failed:", e);
    return { ok: false, status: 0, data: null as any };
  }
}

const fail = (status: number, data: any): RawCompletion => ({ ok: false, status, message: String(data?.error?.message || "") });

export const anthropic: Provider = {
  id: "anthropic",
  async complete({ model, system, messages, maxTokens, search }) {
    if (!process.env.ANTHROPIC_API_KEY) return { ok: false, status: 401, message: "ANTHROPIC_API_KEY is not set" };
    const base: Record<string, unknown> = { model, max_tokens: maxTokens, ...(system ? { system } : {}) };
    const wire: any[] = toWire(messages);

    const sp = searchProvider();
    const explicitAdapter = !!process.env.SEARCH_PROVIDER && sp !== "native" && adapterAvailable(sp);

    // Native search, or none: a single call.
    if (!search || !explicitAdapter) {
      const tools = search ? [{ type: "web_search_20250305", name: "web_search", max_uses: search.maxUses }] : undefined;
      const r = await post({ ...base, messages: wire, ...(tools ? { tools } : {}) });
      if (!r.ok) return fail(r.status, r.data);
      const searches = Number(r.data?.usage?.server_tool_use?.web_search_requests) || 0;
      return {
        ok: true,
        text: responseText(r.data),
        urls: searchedUrls(r.data),
        sources: searchedSources(r.data),
        tokensIn: Number(r.data?.usage?.input_tokens) || 0,
        tokensOut: Number(r.data?.usage?.output_tokens) || 0,
        searches,
      };
    }

    // Our search adapter as a function tool.
    const tool = {
      name: "web_search",
      description: "Search the web. Returns titles, URLs and snippets. Only cite URLs this tool returned.",
      input_schema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
    };
    const urls = new Set<string>();
    const sources: { title: string; url: string }[] = [];
    let tokensIn = 0, tokensOut = 0, searches = 0;
    for (let turn = 0; turn <= search.maxUses; turn++) {
      const canSearch = searches < search.maxUses;
      const r = await post({ ...base, messages: wire, ...(canSearch ? { tools: [tool] } : {}) });
      if (!r.ok) return fail(r.status, r.data);
      tokensIn += Number(r.data?.usage?.input_tokens) || 0;
      tokensOut += Number(r.data?.usage?.output_tokens) || 0;
      const calls = (r.data?.content || []).filter((b: any) => b.type === "tool_use" && b.name === "web_search");
      if (!calls.length || !canSearch) return { ok: true, text: responseText(r.data), urls, sources: sources.slice(0, 8), tokensIn, tokensOut, searches };
      wire.push({ role: "assistant", content: r.data.content });
      const results = [];
      for (const c of calls) {
        searches++;
        const { results: hits } = await webSearch(String(c.input?.query || ""));
        for (const h of hits) {
          urls.add(h.url);
          if (!sources.some((s) => s.url === h.url)) sources.push({ title: h.title || h.url, url: h.url });
        }
        results.push({ type: "tool_result", tool_use_id: c.id, content: JSON.stringify(hits) });
      }
      wire.push({ role: "user", content: results });
    }
    return { ok: false, status: 502, message: "search loop did not finish" };
  },
};
