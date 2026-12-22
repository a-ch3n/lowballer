import OpenAI from "openai";

import { adapterAvailable, searchProvider, webSearch } from "@/lib/search";

import type { Msg, Provider, RawCompletion } from "../types";

/* Alibaba Cloud Model Studio (Qwen) through its OpenAI-compatible endpoint.
   QWEN_BASE_URL is the workspace endpoint, e.g.
   https://<workspace>.us-east-1.maas.aliyuncs.com/compatible-mode/v1
   (keys are region-bound). Search always goes through our own adapter
   (lib/search): Model Studio's built-in search doesn't return source URLs
   through Chat Completions, and isn't available on Qwen4 there at all. */

let client: OpenAI | null = null;
const getClient = () =>
  (client ||= new OpenAI({
    apiKey: process.env.QWEN_API_KEY || "",
    baseURL: process.env.QWEN_BASE_URL || "https://dashscope-us.aliyuncs.com/compatible-mode/v1",
    timeout: 170_000,
    maxRetries: 1,
  }));

const toWire = (system: string | undefined, messages: Msg[]): any[] => [
  ...(system ? [{ role: "system", content: system }] : []),
  ...messages.map((m) => ({
    role: m.role,
    content:
      typeof m.content === "string"
        ? m.content
        : m.content.map((p) =>
            p.type === "text" ? { type: "text", text: p.text } : { type: "image_url", image_url: { url: `data:${p.mediaType};base64,${p.data}` } }
          ),
  })),
];

const TOOL = {
  type: "function" as const,
  function: {
    name: "web_search",
    description: "Search the web. Returns titles, URLs and snippets. Only cite URLs this tool returned.",
    parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  },
};

export const qwen: Provider = {
  id: "qwen",
  async complete({ model, system, messages, search }): Promise<RawCompletion> {
    if (!process.env.QWEN_API_KEY) return { ok: false, status: 401, message: "QWEN_API_KEY is not set" };
    if (search && !adapterAvailable(searchProvider())) {
      return { ok: false, status: 501, message: "Qwen needs SEARCH_PROVIDER (tavily | brave | serper) and its key for research calls" };
    }
    const wire = toWire(system, messages);
    const urls = new Set<string>();
    const sources: { title: string; url: string }[] = [];
    let tokensIn = 0, tokensOut = 0, searches = 0;
    const maxUses = search?.maxUses || 0;

    for (let turn = 0; turn <= maxUses; turn++) {
      const canSearch = !!search && searches < maxUses;
      let r: any;
      try {
        // No max_tokens: Model Studio's guidance for these models. Thinking off
        // keeps latency and cost predictable for JSON tasks.
        r = await getClient().chat.completions.create({
          model,
          messages: wire,
          ...(canSearch ? { tools: [TOOL] } : {}),
          // @ts-expect-error Model Studio extension, passed through as-is
          enable_thinking: false,
        });
      } catch (e: any) {
        return { ok: false, status: Number(e?.status) || 0, message: String(e?.message || e) };
      }
      tokensIn += r.usage?.prompt_tokens || 0;
      tokensOut += r.usage?.completion_tokens || 0;
      const msg = r.choices?.[0]?.message;
      const calls = (msg?.tool_calls || []).filter((c: any) => c.function?.name === "web_search");
      if (!calls.length || !canSearch) {
        return { ok: true, text: String(msg?.content || ""), urls, sources: sources.slice(0, 8), tokensIn, tokensOut, searches };
      }
      wire.push({ role: "assistant", content: msg.content || "", tool_calls: msg.tool_calls });
      for (const c of calls) {
        searches++;
        let query = "";
        try {
          query = String(JSON.parse(c.function.arguments || "{}").query || "");
        } catch {}
        const { results } = await webSearch(query);
        for (const h of results) {
          urls.add(h.url);
          if (!sources.some((s) => s.url === h.url)) sources.push({ title: h.title || h.url, url: h.url });
        }
        wire.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(results) });
      }
    }
    return { ok: false, status: 502, message: "search loop did not finish" };
  },
};
