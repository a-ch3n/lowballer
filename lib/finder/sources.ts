/* Where Finder listings come from. Today: only what you paste yourself.
   A future authorized source (an official partner API, a feed you have
   rights to) implements ListingSource and is added to SOURCES — the import
   route, duplicate check and deal math don't change.

   Rules for any source: no scraping that breaks a site's terms, no logged-in
   session automation, no bypassing bot protection, never anyone's password
   or cookies. */

import { canonicalListingUrl, parsePasted } from "./parse";
import type { CategoryId } from "./settings";

export type ListingCandidate = {
  url: string | null; // canonical, used for duplicate detection
  title: string;
  askingCents: number | null;
  description: string;
  location: string;
  condition: string;
  category: CategoryId | null;
};

export interface ListingSource {
  id: string;
  label: string;
  /** True when this source can run without the user typing anything. */
  automatic: boolean;
  /** Turn the source's input into candidates for the user to review. */
  candidates(input: unknown): Promise<ListingCandidate[]>;
}

/** The one source today: the user's own paste (URL + copied text). */
export const manualPaste: ListingSource = {
  id: "manual_paste",
  label: "Pasted by you",
  automatic: false,
  async candidates(input) {
    const b = (input && typeof input === "object" ? input : {}) as { url?: string; text?: string };
    const p = parsePasted(String(b.text || ""));
    return [{ url: canonicalListingUrl(b.url), title: p.title, askingCents: p.priceCents, description: p.description, location: p.location, condition: p.condition, category: p.category }];
  },
};

export const SOURCES: ListingSource[] = [manualPaste];
