import { ShareIntentProvider, useShareIntentContext } from 'expo-share-intent';
import type { ReactNode } from 'react';

/* iOS Share Extension / Android share intent (expo-share-intent). Sharing
   a listing from the Facebook, OfferUp, eBay or Craigslist app lands here:
   only what the user chose to share — no scraping, no logging in anywhere.
   share.web.tsx is the no-op web version. */

export type IncomingShare = {
  url: string | null; // a link in what was shared
  text: string; // shared text + the page title, if the source app sent one
  files: { path: string; mimeType: string; width?: number | null; height?: number | null }[];
};

export function ShareProvider({ children }: { children: ReactNode }) {
  return <ShareIntentProvider options={{ resetOnBackground: true }}>{children}</ShareIntentProvider>;
}

export function useIncomingShare(): { share: IncomingShare | null; clear: () => void } {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  if (!hasShareIntent || !shareIntent) return { share: null, clear: resetShareIntent };
  const title = shareIntent.meta?.title ?? '';
  const text = [title, shareIntent.text ?? ''].filter(Boolean).join('\n').trim();
  const files = (shareIntent.files ?? [])
    .filter((f) => f.mimeType?.startsWith('image/'))
    .map((f) => ({ path: f.path, mimeType: f.mimeType, width: (f as any).width ?? null, height: (f as any).height ?? null }));
  return { share: { url: shareIntent.webUrl ?? null, text, files }, clear: resetShareIntent };
}
