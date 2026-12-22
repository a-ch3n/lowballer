/* Provider-neutral shapes for lib/ai. Routes build messages in this form;
   each provider translates them into its own wire format. */

export type Tier = "fast" | "strong" | "vision";
export type Task = "extract" | "research" | "vehicle" | "negotiate" | "draft" | "risk" | "command" | "eval";
export type ProviderId = "anthropic" | "qwen";

export type Part = { type: "text"; text: string } | { type: "image"; mediaType: string; data: string };
export type Msg = { role: "user" | "assistant"; content: string | Part[] };

export type UsageCtx = {
  route: string;
  userId?: string | null;
  ip?: string | null;
  pro?: boolean;
};

export type Failure = { http: number; body: { error: string; detail?: string } };

/** What a provider returns for one completion (tool loops included). */
export type RawCompletion =
  | {
      ok: true;
      text: string;
      urls: Set<string>; // every URL the search step actually returned
      sources: { title: string; url: string }[];
      tokensIn: number;
      tokensOut: number;
      searches: number;
    }
  | { ok: false; status: number; message: string };

export type CompleteOpts = {
  task: Task;
  system?: string;
  messages: Msg[];
  maxTokens?: number;
  /** Let the model search the web, at most `maxUses` searches. */
  search?: { maxUses: number };
  ctx: UsageCtx;
};

export type Completion =
  | (Extract<RawCompletion, { ok: true }> & { provider: ProviderId; model: string; costMicros: number })
  | { ok: false; failure: Failure };

export interface Provider {
  id: ProviderId;
  complete(args: { model: string; system?: string; messages: Msg[]; maxTokens: number; search?: { maxUses: number } }): Promise<RawCompletion>;
}
