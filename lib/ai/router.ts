import type { Msg, ProviderId, Task, Tier } from "./types";

/* Which provider and model each task uses. Provider: AI_PROVIDER
   (anthropic | qwen), overridable per task with AI_PROVIDER_<TASK>, e.g.
   AI_PROVIDER_EXTRACT=qwen while the eval gate runs (ARCHITECTURE-OS.md §3.4).
   Model IDs only ever come from env; the defaults below are today's models
   (Anthropic: unchanged behavior) and Model Studio's Dec-2026 recommendations. */

const TASK_TIER: Record<Task, Tier> = {
  extract: "fast",
  draft: "fast",
  negotiate: "fast",
  research: "strong",
  vehicle: "strong",
  risk: "strong",
  command: "strong",
  eval: "strong",
};

function models(provider: ProviderId): Record<Tier, string> {
  const e = process.env;
  if (provider === "qwen") {
    return {
      strong: e.QWEN_MODEL_TEXT || "qwen4-max",
      fast: e.QWEN_MODEL_FAST || "qwen3.8-flash",
      vision: e.QWEN_MODEL_VISION || "qwen3.7-plus",
    };
  }
  const base = e.ANTHROPIC_MODEL_TEXT || "claude-sonnet-4-6";
  return { strong: base, fast: e.ANTHROPIC_MODEL_FAST || base, vision: e.ANTHROPIC_MODEL_VISION || base };
}

export function providerFor(task: Task): ProviderId {
  const v = (process.env[`AI_PROVIDER_${task.toUpperCase()}`] || process.env.AI_PROVIDER || "anthropic").trim().toLowerCase();
  return v === "qwen" ? "qwen" : "anthropic";
}

const hasImages = (messages: Msg[]) => messages.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === "image"));

/** Provider + model for a task. Image input on a fast task uses the vision
 *  model; strong models on both providers take images. */
export function route(task: Task, messages: Msg[], forced?: ProviderId): { provider: ProviderId; model: string; tier: Tier } {
  const provider = forced || providerFor(task);
  let tier = TASK_TIER[task];
  if (tier === "fast" && hasImages(messages)) tier = "vision";
  return { provider, model: models(provider)[tier], tier };
}
