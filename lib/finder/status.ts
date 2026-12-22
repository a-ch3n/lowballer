/* Finder statuses are a simpler view of the Deal state machine
   (lib/os/states.ts). Each status maps to one target state; moving between
   statuses walks the allowed transitions, so every step is still recorded
   as a DealEvent. Pure — shared by the server and the page. */

import { canTransition, STATES, type DealState } from "../os/states.ts";

export const STATUSES = ["new", "contacted", "offer_sent", "bought", "listed", "sold", "passed"] as const;
export type Status = (typeof STATUSES)[number];
export const isStatus = (s: unknown): s is Status => typeof s === "string" && (STATUSES as readonly string[]).includes(s);

export const STATUS_LABEL: Record<Status, string> = {
  new: "New",
  contacted: "Contacted",
  offer_sent: "Offer sent",
  bought: "Bought",
  listed: "Listed",
  sold: "Sold",
  passed: "Passed",
};

/** Statuses still being hunted (shown in the deal sections). */
export const OPEN_STATUSES: Status[] = ["new", "contacted", "offer_sent"];

export function statusOf(state: string): Status {
  switch (state) {
    case "contacted":
      return "contacted";
    case "offer_sent":
    case "negotiating":
      return "offer_sent";
    case "won":
    case "acquired":
    case "reconditioning":
      return "bought";
    case "listed":
      return "listed";
    case "sold":
    case "closed":
      return "sold";
    case "lost":
      return "passed";
    default:
      return "new";
  }
}

export const TARGET_STATE: Record<Status, DealState> = {
  new: "watching",
  contacted: "contacted",
  offer_sent: "offer_sent",
  bought: "acquired",
  listed: "listed",
  sold: "sold",
  passed: "lost",
};

// "Contacted" is tried last, so jumping ahead (e.g. New → Bought) goes
// through "Offer sent", the usual route, when both are equally short.
const ORDER: DealState[] = [...STATES.filter((x) => x !== "contacted"), "contacted"];

/** Shortest chain of allowed user moves from one state to another, or null. */
export function pathTo(from: DealState, to: DealState): DealState[] | null {
  if (from === to) return [];
  const prev = new Map<DealState, DealState>();
  const queue: DealState[] = [from];
  const seen = new Set<DealState>([from]);
  while (queue.length) {
    const cur = queue.shift() as DealState;
    for (const next of ORDER) {
      if (seen.has(next) || !canTransition(cur, next, "user").ok) continue;
      seen.add(next);
      prev.set(next, cur);
      if (next === to) {
        const path: DealState[] = [to];
        let p = cur;
        while (p !== from) {
          path.unshift(p);
          p = prev.get(p) as DealState;
        }
        return path;
      }
      queue.push(next);
    }
  }
  return null;
}
