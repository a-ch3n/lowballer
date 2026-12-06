# Lowballer mobile (iOS first, Android second)

Expo SDK 58 + Expo Router + TypeScript. Talks only to the Lowballer API on Vercel — no AI or payment keys in the app.

## What's here (step 1)

- **Share sheet intake** — share a listing from the Facebook Marketplace, OfferUp, eBay or Craigslist app → Lowballer (iOS Share Extension / Android share intent via `expo-share-intent`). Facebook links go through link scan (`/api/listing`, including `facebook.com/share/…` links); everything else is read from the shared text, page title and images.
- **Scan** — paste a Marketplace link, take/pick up to 6 photos, or paste text → **Read listing** (`/api/extract`, free) fills the form → **Run appraisal** (`/api/appraise`, one metered research call).
- **Appraisal** — locked teaser with **Unlock — $5** (opens lowballer.org checkout; pull to refresh after) or the full result: deal-score gauge, your lowball, price-range bar, offer grid, red flags, comps, repairs, flip, checklist.
- **Account** — magic-link sign-in (PKCE: the emailed link reopens the app via `lowballer://auth?code=…`), Pro status, sign out.

## Run it

The Share Extension and the native modules need a **development build** — Expo Go won't work.

```bash
cd mobile
npm install
npx eas-cli@latest build --profile development --platform ios   # cloud build, no Xcode needed
npx expo start --dev-client
```

Or with Xcode installed: `npx expo run:ios`.

`npx expo start --web` runs a web preview of the screens. API calls from `localhost` are blocked by the browser (CORS) — that's web-only; the native app isn't affected.

Point the app at another API (e.g. a Vercel preview) with `EXPO_PUBLIC_API_URL=https://… npx expo start`. Default: `https://lowballer.org`.

## Before the first real build

- **Bundle ID** `org.lowballer.app` (app.json) is permanent once the app is on the App Store — change it now if you want a different one.
- **App icon / splash** are still the Expo template images in `assets/` — replace with the blue-arrow logo.
- The server changes this app needs (Bearer sign-in, `/api/auth/token`, `/api/extract`, `deal` in results) must be deployed first.

## Checks

```bash
npx tsc --noEmit
npx expo lint
npx expo-doctor
```

## Layout

```
src/app/            screens (Expo Router)
  _layout.tsx       providers: share intent → auth → theme; root stack
  (tabs)/index.tsx  Scan
  (tabs)/account.tsx
  appraisal/[id].tsx
  auth.tsx          lowballer://auth?code=… (magic-link landing)
src/components/     ui (buttons, cards, fields…), Gauge, PriceRange
src/lib/            api client, auth (PKCE), photos, share intake, types, format
src/constants/      theme tokens (same black/white/blue as the web)
```
