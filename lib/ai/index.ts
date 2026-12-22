import type { z } from "zod";

import { extractJson, upstreamFailure } from "@/lib/anthropic";
import { searchProvider } from "@/lib/search";

import { checkBudget, recordUsage } from "./budget";
import { anthropic } from "./providers/anthropic";
import { qwen } from "./providers/qwen";
import { route } from "./router";
import type { CompleteOpts, Completion, Failure, Msg, Part, ProviderId } from "./types";

/* The one way the app calls a model (ARCHITECTURE-OS.md §3). Routes never
   import a vendor SDK: they call complete() / completeJson() with a task,
   and lib/ai/router picks the provider + model. Every call is budget-checked
   first and logged to UsageEvent after. */

export type { Msg, Part, Failure, ProviderId };
const PROVIDERS = { anthropic, qwen };

export async function complete(opts: CompleteOpts & { provider?: ProviderId }): Promise<Completion> {
  const over = await checkBudget(opts.ctx);
  if (over) return { ok: false, failure: over };

  const { provider, model } = route(opts.task, opts.messages, opts.provider);
  const raw = await PROVIDERS[provider].complete({
    model,
    system: opts.system,
    messages: opts.messages,
    maxTokens: opts.maxTokens || 1500,
    search: opts.search,
  });
  if (!raw.ok) {
    if (raw.status === 501) return { ok: false, failure: { http: 503, body: { error: "ai_config", detail: "Research is temporarily unavailable. Please try again later." } } };
    console.error(`[ai:${provider}/${model}]`, raw.status, raw.message.slice(0, 300));
    return { ok: false, failure: upstreamFailure(raw.status, { error: { message: raw.message } }) as Failure };
  }
  const costMicros = await recordUsage(opts.ctx, {
    task: opts.task,
    provider,
    model,
    tokensIn: raw.tokensIn,
    tokensOut: raw.tokensOut,
    searches: raw.searches,
    searchProvider: provider === "anthropic" && !process.env.SEARCH_PROVIDER ? "native" : searchProvider(),
  });
  return { ...raw, provider, model, costMicros };
}

type JsonOk<T> = { ok: true; value: T; completion: Extract<Completion, { ok: true }>; retried: boolean };

/** complete() + parse the first {...} block + validate with zod. On a parse
 *  or validation failure, retries once (no search, no images) with the
 *  errors appended. `invalid` is the Failure returned if the retry fails too. */
export async function completeJson<S extends z.ZodTypeAny>(
  opts: CompleteOpts & { provider?: ProviderId; schema: S; invalid: Failure }
): Promise<JsonOk<z.infer<S>> | { ok: false; failure: Failure }> {
  const first = await complete(opts);
  if (!first.ok) return first;

  const check = (text: string): { ok: true; value: z.infer<S> } | { ok: false; errors: string[] } => {
    const parsed = extractJson(text);
    if (parsed.error) return { ok: false, errors: [parsed.error] };
    const r = opts.schema.safeParse(parsed.value);
    if (r.success) return { ok: true, value: r.data };
    return { ok: false, errors: r.error.issues.slice(0, 12).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`) };
  };

  const c1 = check(first.text);
  if (c1.ok) return { ok: true, value: c1.value, completion: first, retried: false };

  console.warn(`[ai] ${opts.task} JSON invalid, retrying once:`, c1.errors);
  const textOnly = (m: Msg): Msg =>
    typeof m.content === "string" ? m : { role: m.role, content: m.content.filter((p): p is Extract<Part, { type: "text" }> => p.type === "text") };
  const retry = await complete({
    ...opts,
    search: undefined,
    messages: [
      ...opts.messages.map(textOnly),
      { role: "assistant", content: first.text.trim() || "{}" },
      { role: "user", content: `Your JSON failed validation:\n${c1.errors.map((e) => `- ${e}`).join("\n")}\nReturn the complete corrected JSON object only.` },
    ],
  });
  if (!retry.ok) return retry;
  const c2 = check(retry.text);
  if (!c2.ok) {
    console.error(`[ai] ${opts.task} JSON invalid after retry:`, c2.errors);
    return { ok: false, failure: opts.invalid };
  }
  for (const u of first.urls) retry.urls.add(u);
  return { ok: true, value: c2.value, completion: { ...retry, sources: first.sources.length ? first.sources : retry.sources }, retried: true };
}

/** Converts Anthropic-shaped content (what the web page still sends) into
 *  provider-neutral parts. */
export function fromAnthropicContent(content: unknown): Part[] | string | null {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  const parts: Part[] = [];
  for (const b of content) {
    if (b?.type === "text" && typeof b.text === "string") parts.push({ type: "text", text: b.text });
    else if (b?.type === "image" && b.source?.type === "base64" && typeof b.source.data === "string") {
      parts.push({ type: "image", mediaType: String(b.source.media_type || "image/jpeg"), data: b.source.data });
    }
  }
  return parts.length ? parts : null;
}
