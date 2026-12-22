/* The Deal state machine (ARCHITECTURE-OS.md §2). One table: which moves
   are allowed, and who may make them. Agents may only make "internal"
   moves; anything that implies an action in the world (an offer sent, a
   purchase, a listing, a sale) needs the user. */

export const STATES = [
  "watching",
  "analyzed",
  "contacted",
  "offer_sent",
  "negotiating",
  "won",
  "lost",
  "acquired",
  "reconditioning",
  "listed",
  "sold",
  "closed",
] as const;
export type DealState = (typeof STATES)[number];

export const STATE_LABEL: Record<DealState, string> = {
  watching: "Watching",
  analyzed: "Analyzed",
  contacted: "Contacted",
  offer_sent: "Offer sent",
  negotiating: "Negotiating",
  won: "Won",
  lost: "Lost",
  acquired: "Acquired",
  reconditioning: "Reconditioning",
  listed: "Listed",
  sold: "Sold",
  closed: "Closed",
};

const PRE_ACQUIRED: DealState[] = ["watching", "analyzed", "contacted", "offer_sent", "negotiating", "won"];

const NEXT: Record<DealState, DealState[]> = {
  watching: ["analyzed", "contacted", "offer_sent", "lost"],
  analyzed: ["watching", "contacted", "offer_sent", "lost"],
  contacted: ["offer_sent", "negotiating", "won", "watching", "lost"],
  offer_sent: ["negotiating", "won", "lost", "analyzed", "contacted"],
  negotiating: ["won", "lost", "offer_sent"],
  won: ["acquired", "lost"],
  lost: ["watching", "analyzed"],
  acquired: ["reconditioning", "listed"],
  reconditioning: ["listed"],
  listed: ["sold", "reconditioning"],
  sold: ["closed"],
  closed: [],
};

/** Moves an agent may make on its own. Everything else is the user's. */
const AGENT_ALLOWED = new Set(["watching>analyzed", "analyzed>watching"]);

export const isState = (s: unknown): s is DealState => typeof s === "string" && (STATES as readonly string[]).includes(s);

export function canTransition(from: DealState, to: DealState, actor: "user" | "system" | `agent:${string}`): { ok: true } | { ok: false; reason: string } {
  if (from === to) return { ok: false, reason: "already in that state" };
  // Lost is reachable from anything before acquisition.
  const allowed = NEXT[from].includes(to) || (to === "lost" && PRE_ACQUIRED.includes(from));
  if (!allowed) return { ok: false, reason: `can't go from ${STATE_LABEL[from]} to ${STATE_LABEL[to]}` };
  if (actor.startsWith("agent:") && !AGENT_ALLOWED.has(`${from}>${to}`)) {
    return { ok: false, reason: "agents can only suggest this move; the user makes it" };
  }
  return { ok: true };
}

export const nextStates = (from: DealState): DealState[] =>
  Array.from(new Set([...NEXT[from], ...(PRE_ACQUIRED.includes(from) && from !== "lost" ? (["lost"] as DealState[]) : [])]));
