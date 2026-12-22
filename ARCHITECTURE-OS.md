# Lowballer OS — architecture

Status: **Phase 1 built** on branch `os-phase1` (Dec 9, 2026), with every recommendation in §12 taken. See §13 for what shipped and the setup steps. Phases 2–4 are not started.
Goal: every appraisal becomes a **Deal** the user manages from first look to closed books, with AI doing the work at each stage, real data behind every number, and the user making every external move.

---

## 0. Where the spec and the repo disagree — decide these first

The spec was written against an older snapshot. Today's repo (see CLAUDE.md) differs in ways that change the plan:

| Spec assumes | Repo today | Recommendation |
|---|---|---|
| No accounts/DB; HMAC-cookie metering | **Postgres (Railway) + Prisma 6.19.3**, magic-link sessions, Bearer tokens for the mobile app, Stripe webhooks already the source of truth | **Keep it.** See §1 for the one-paragraph justification. |
| Keep 3 free appraisals | **Pay per result** ($5 unlock after a teaser) + Pro $30/mo; no free tier. You chose to keep this on Dec 6 for the app. | Keep pay-per-result unless you say otherwise. The entitlements model (§7) supports either. |
| `app/api/flip-analyze`, Zillow mode | Neither exists. Real estate would be new. | Real estate becomes a new vertical pack (Phase 2–3). |
| `lib/ai/provider.ts` (TypeScript) | Web app is **JavaScript-only** by convention; the mobile app is TypeScript. | **Decide:** (a) JS + JSDoc types + zod (no build change), or (b) turn on TypeScript for new web code (`allowJs`, gradual). I recommend (b) for `lib/` only — the OS layer is big enough to benefit. |
| "Minimalist Tailwind UI" | **No Tailwind** by convention; dark black/white/blue inline-style system just shipped. | Keep the existing style system. Adding Tailwind now means two styling systems. |
| Default model = Qwen | Claude (`claude-sonnet-4-6`) with Anthropic's native web search; anti-hallucination checks depend on getting **source URLs back from search**. | Build the provider abstraction exactly as specified, but **flip the default to Qwen only after an eval gate passes** (§3.4). Qwen's Chat-Completions search doesn't return source URLs (§3.3), so search moves to our own search tool. |
| PWA share target | A native **Expo app with a Share Extension** is already in progress (`mobile/`). | Do both: the PWA share target covers Android/desktop web users who won't install the app; same intake endpoint. |

Other facts that shape the plan:
- **eBay sold data is gated.** The Marketplace Insights API (sold history) is a limited release for approved partners; the Browse API (active listings) is open to registered developers. Sold comps keep coming from web search unless eBay approves us.
- **car-part.com has no public API**; using it would mean scraping, which we don't do. Parts pricing comes from eBay Browse (eBay Motors parts) + web search, labeled as estimates.
- **Vercel plan.** Runtime logs show the **Hobby** plan (logs kept ~1 hour). Cron frequency, function duration and log retention on Hobby are tight for background agents — Phase 4 likely needs Vercel Pro or Inngest (§9).

---

## 1. Accounts and database — keep what's there

The spec asks to choose Supabase or Clerk + Neon and justify it. **Recommendation: neither — keep Railway Postgres + Prisma + our magic-link sessions.** It already holds paying users' identity and Pro status, Stripe webhooks already write to it, the web uses cookies and the mobile app uses Bearer tokens against the same `Session` table, and both clients share one Pro entitlement today. Supabase or Clerk would buy hosted OAuth, row-level security and a dashboard, but cost a migration of live paying users, a second auth system during cutover, and per-MAU pricing (Clerk) — for needs our ~200 lines of auth already meet (CLAUDE.md also asks not to add an auth framework). What's actually missing is **schema**, not a database: that's §2. If we later want Google/Apple sign-in, it slots into the existing `User`/`Session` model.

---

## 2. Data model

Prisma, Postgres. Money is **integer cents** everywhere. Every table has `createdAt`/`updatedAt`. New tables only — existing `User`, `Session`, `LoginToken`, `Appraisal` stay (Appraisal is folded into Analysis by the migration, §8).

```
User                 (existing) + plan, budgetCentsMonth, inboundToken, alertPrefs Json
Entitlement          userId, key ("appraisals.unlimited", "repricing.daily", "sources.paid", "seats"), value Json,
                     source ("stripe" | "iap" | "grant"), expiresAt     -- plans become bundles of entitlements
Deal                 id, userId, vertical ("car"|"salvage"|"realestate"|"goods"|…), state, title,
                     sourceType ("paste"|"link"|"photo"|"share"|"extension"|"email"|"csv"|"vin"),
                     sourceUrl?, sourceListingId?, askingCents?, location { text, lat?, lng? },
                     raw Json (extracted fields as received), score Json (profit, roi, confidence, distance, risk),
                     watchNextAt?, archivedAt?
DealEvent            id, dealId, actor ("user"|"agent:<name>"|"system"), type, payload Json   -- activity log, append-only
Photo                id, userId, dealId?, kind ("listing"|"condition"|"recon_before"|"recon_after"|"receipt"),
                     storageKey, width, height, sha256
Analysis             id, dealId, version (1,2,3… never overwritten), kind ("appraisal"|"risk"|"reprice"),
                     provider, model, inputsHash, output Json (vertical schema), offer Json, confidence,
                     sources Json [{ name, url, fetchedAt }], tokensIn, tokensOut, costMicros,
                     locked Boolean, unlockedAt?, legacyResultId? (old lb_result id)
Comp                 id, source, url, title, priceCents, status ("sold"|"active"), observedAt (sale/list date),
                     fetchedAt, vertical, attrs Json, fingerprint UNIQUE      -- cached, reused across deals
AnalysisComp         analysisId, compId, weight
OfferThread          id, dealId
OfferMessage         id, threadId, from ("me"|"seller"|"draft"), text, priceCents?, decision?, sentAt?  -- "draft" until the user marks it sent
InventoryItem        id, dealId UNIQUE, acquiredAt, costBasisCents, listedAt?, soldAt?, salePriceCents?, channel?
Part                 id, inventoryItemId, name, estCents, actualCents?, vendorUrl?, status
LedgerEntry          id, userId, dealId?, inventoryItemId?, direction ("in"|"out"), category (purchase, parts,
                     labor, fees, shipping, transport, holding, sale, other), amountCents, occurredAt, note, photoId?
MileageLog           id, userId, dealId?, miles, purpose, occurredAt
Task                 id, userId, dealId?, title, dueAt?, doneAt?, createdBy ("user"|"agent:<name>")
SourceCache          key UNIQUE, source, payload Json, fetchedAt, expiresAt        -- TTL per source (§4)
UsageEvent           id, userId?, ipHash?, route, provider, model, tokensIn, tokensOut, searches, costMicros
InboundMessage       id, userId, from, subject, receivedAt, parsedDealIds, status
```

### Deal state machine

```
Watching → Analyzed → Offer Sent → Negotiating → Won ─→ Acquired → Reconditioning → Listed → Sold → Closed
                 └──────────────┴──────────────┴→ Lost        (any pre-Acquired state can go to Lost / Archived)
```

`Contacted` (added with the Finder) sits beside Offer Sent: you messaged the seller but haven't named a price. Watching / Analyzed → Contacted → Offer Sent / Negotiating / Won / Lost. It's a user move, like Offer Sent.

- Transitions live in one table in code (`lib/os/states.ts`): allowed `from → to`, required fields (Acquired needs a purchase price → creates a purchase LedgerEntry + InventoryItem), and **who may trigger it**.
- **Guardrail in the state machine itself:** agents may only *suggest* transitions that imply an action in the world (Offer Sent, Won, Acquired, Listed, Sold). Those need a user action. Agents may move Watching ↔ Analyzed and create Tasks.
- Every transition writes a DealEvent.

### Vertical packs

A vertical is configuration plus a little code, not a new code path:

```
lib/verticals/<id>/
  index.js         { id, label, states?, intake: extractSchema, analysis: analysisSchema (zod),
                     prompts: { extract, appraise, risk, listing }, sources: ["nhtsa", "ebay", …],
                     fees: {...}, math: (analysis, inputs) => deal, checklist, riskRules }
```

Packs: **car** (today's vehicle analysis), **salvage** (Copart/IAAI fees, title rules, max bid), **goods** (today's item mode + platform fee tables), **realestate** (new — 70% rule, ARV, rehab, rent). Electronics, furniture, tools and sneakers start as `goods` sub-packs that only override prompts, checklists and fees. `lib/dealMath.js` splits into each pack's `math`.

---

## 3. Model layer

### 3.1 One interface

```
lib/ai/
  provider.(js|ts)   ai.run({ task, messages, images?, schema?, tools?, user, route })
                       → { json?, text, toolCalls?, usage, model, provider }
  router.js          task → tier → model, per provider (table below)
  providers/qwen.js        openai SDK, baseURL = QWEN_BASE_URL
  providers/anthropic.js   wraps today's lib/anthropic.js
  json.js            zod validate → on failure retry once with the validation error appended → else fail cleanly
  budget.js          pre-call budget check + UsageEvent logging
```

Every route calls `ai.run`, never a vendor SDK. `AI_PROVIDER=qwen|anthropic` switches everything; `AI_PROVIDER_<TASK>` can override one task (useful during the eval period).

### 3.2 Routing table

| Task | Tier | Qwen (from Model Studio docs, Dec 2026) | Anthropic fallback |
|---|---|---|---|
| Listing extraction (text) | fast | `qwen3.8-flash` | claude-haiku-5-5 |
| Screenshot / photo extraction, condition grading, damage tags | vision | `qwen3.7-plus` (Plus/Max/Flash all take images; `qwen3-vl-plus` also listed) | claude-sonnet-5-5 |
| Final valuation, risk reasoning | strong | `qwen4-max` | claude-sonnet-5-5 |
| Drafting messages, listing copy | fast | `qwen3.8-flash` | claude-haiku-5-5 |
| Seller-reply reading (negotiation) | fast | `qwen3.8-flash` | claude-haiku-5-5 |
| Command bar routing / tool calling | strong | `qwen4-max` | claude-sonnet-5-5 |

Model IDs live **only in env** (`QWEN_MODEL_TEXT`, `QWEN_MODEL_VISION`, `QWEN_MODEL_FAST`), with these as `.env.example` defaults. List prices (international, per 1M tokens in/out): qwen4-max $1.50/$4.50, qwen3.7-plus $0.40/$1.60, qwen3.8-flash $0.15/$0.47. New accounts get 1M free tokens per model (Singapore region, 90 days).

### 3.3 Web search — use our own search tool

Model Studio does offer built-in search (`enable_search` + `search_options`), but:
- through the OpenAI-compatible **Chat Completions** API it's **not supported on qwen4-max / Qwen3.8**, only on Qwen3.7, Plus and Flash;
- Chat Completions returns a search **count**, not the **source URLs**. Our anti-hallucination rule (a comp is kept only if its URL appeared in real search results) needs the URLs;
- it costs $10 per 1,000 calls internationally, plus the retrieved text billed as input tokens.

So: **`lib/search/`** with one interface (`search(query, { site?, recency? }) → [{ title, url, snippet, publishedAt }]`) and adapters for **Tavily** (default: 1,000 free credits/mo, results shaped for LLMs), **Brave** (independent index; no free tier since Feb 2026) and **Serper** (cheapest per call; raw Google results), picked by `SEARCH_PROVIDER`. It's exposed to the model as a `web_search` tool through function calling. We execute it, cache it, and keep the URL list for verification, **identically for every provider**. Anthropic's native search remains available as `SEARCH_PROVIDER=native` when `AI_PROVIDER=anthropic`.

### 3.4 Eval gate before switching the default

Smaller/cheaper models break JSON and invent numbers more often. Before `AI_PROVIDER=qwen` becomes the production default:
- a fixed set of ~30 real listings (cars, salvage, goods, the scam sample) with expected ranges;
- run both providers and compare **schema pass rate**, **comps that survive URL verification**, **valuation error vs known sale prices**, **red-flag precision**, latency and cost per appraisal;
- switch when Qwen is within an agreed tolerance. The harness lives in `scripts/eval/` and reruns on every prompt change.

### 3.5 Other notes
- JSON: Qwen supports `json_schema` (strict) on the models above. With image input it falls back to `json_object`, which requires the word "JSON" in the prompt. zod validation + one retry covers both providers.
- Tool calling: Qwen doesn't support `tool_choice: "required"`. Pass `enable_thinking: false` where docs show it.
- **Privacy:** listing text and user photos would go to Alibaba Cloud. Use the **US (Virginia) endpoint**, and update the privacy policy before switching. Keys are region-bound.

### 3.6 Cost controls
- `SourceCache` and comp reuse. Search results are cached 24h per normalized query.
- Analysis dedupe: same `inputsHash` within 24h → reuse, don't re-run.
- `UsageEvent` per call (user, route, model, tokens, searches, cost). The pre-call check enforces the user's monthly budget (by plan), the existing free/locked caps, and a global monthly cap. Over budget → a clear UI message, never a silent failure.

---

## 4. Data sources

`lib/sources/<name>.js`, each implementing any of `search(q)`, `getComps(deal)`, `enrich(deal)`. Each is enabled by an env flag plus its key, returns `null` when off or failing (callers degrade), and stamps every number with `{ source, url?, fetchedAt }`.

| Source | Use | Vertical | Cost / access | Phase |
|---|---|---|---|---|
| **NHTSA vPIC** | VIN decode | car, salvage | Free, no key | 2 |
| **NHTSA recalls + complaints** | Recall / known-issue flags | car, salvage | Free, no key | 2 |
| **eBay Browse API** | Active listings, parts prices | goods, car parts | Free; eBay developer account + OAuth app token | 2 |
| eBay Marketplace Insights | Sold history (90 days) | goods | **Approval-gated, limited release** — apply, don't plan on it | optional |
| Web search (Tavily/Brave/Serper) | Sold comps, rebuilt-title comps, parts, everything else | all | Tavily 1,000 free/mo; then ~$5–8 per 1,000 | 1 |
| ScrapeCreators | FB Marketplace link scans (already live) | all | ~1 credit/listing | live |
| **Maps** (Mapbox or Google Routes; OSRM self-host = free) | Pickup distance, drive time, route batching | all | Mapbox free tier, then metered | 2 |
| Platform fee tables (eBay, Mercari, Poshmark, OfferUp, FB shipping) | Net-proceeds math | goods | Free (static config, dated, reviewed quarterly) | 2 |
| Copart / IAAI buyer-fee + title-by-state tables | Max bid | salvage | Free (static, dated) | 2 |
| MarketCheck | Car listing comps, price predictions | car | **Paid** (per-call; published rates conflict — quote needed) | optional |
| Keepa | Amazon price history | goods | **Paid** | optional |
| VinAudit (NMVTIS) | Title brands, salvage, odometer history | car, salvage | **Paid**; API pricing by quote | optional |
| RentCast | Property comps, rent estimates | realestate | 50 free calls/mo, then paid | 3 |
| ATTOM | Property data | realestate | **Paid**, sales-led | optional |
| Shippo or EasyPost | Shipping quotes for resale | goods | Free to quote, pay per label | 3 |
| car-part.com | Used parts | — | **Excluded:** no public API; would require scraping | — |

Every adapter's API terms, quota and price get re-checked when it's built; the table records what was true in Dec 2026. Cache TTLs: VIN decode forever; recalls 7 days; comps 24h (active) / 30 days (sold); maps 30 days; fee tables per release.

### Intake (no scraping, no session cookies)
- **Share:** native Share Extension (`mobile/`, in progress) + **PWA `share_target`** in the web manifest → `POST /api/intake/share`.
- **Email forwarding:** per-user address `deals+<token>@in.lowballer.org` via **Postmark inbound** (or Resend inbound) → `POST /api/intake/email` webhook → parse alert emails (FB, Craigslist, OfferUp, eBay saved searches) → **Watching** deals. The webhook signature is verified, and only allow-listed sender patterns are parsed.
- **Bulk:** CSV / URL list import → Watching deals (URLs only resolve where we have a sanctioned path: FB via the vendor; others become Watching with the URL and need a screenshot or extension to analyze).
- **Extension:** keeps its `#lb=` handoff; when signed in it creates a Deal.
- Facebook, Zillow and Copart pages behind a sign-in only arrive through the extension, a share, email forwarding or paste.

---

## 5. Tool registry and agents

`lib/tools/` — one registry, used by the command bar, background jobs and the model (as function-calling tools). Each tool declares a zod input schema, an **effect class** and the entitlement it needs.

| Tool | Effect class |
|---|---|
| createDeal, addTask, logExpense, transitionDeal* | internal write |
| runAnalysis, fetchComps, decodeVin, checkRecalls, estimateRepairs, quoteShipping, planRoute, summarizePortfolio | read / compute |
| draftMessage, generateListing | **draft only** |

\* `transitionDeal` is limited to agent-allowed transitions (§2).

**Hard rule:** there is no tool that sends a message, places a bid, buys, lists or posts anything. Drafts are copied by the user. Every agent call writes a DealEvent (`actor: "agent:<name>"`, input, output summary, cost).

Background jobs: re-price Watching deals, parse forwarded alerts, flag stale inventory, send nudges. They run on **Vercel Cron** if the plan allows the frequency, otherwise **Inngest** (retries, fan-out, step functions). Recommend Inngest for Phase 4.

---

## 6. Apps

| App | Phase | Notes |
|---|---|---|
| Deal Board (kanban + table, deal score, filters) | 1 | Replaces "My deals" (localStorage) with server-side Deals |
| Analyze → saved Deal + full flip calculator | 1–2 | Purchase, fees, parts, labor, transport, holding, sell fees, tax → net + ROI, in the vertical's `math` |
| Risk & scam check | 2 | Builds on today's red flags: stock/reused photos (perceptual hash vs other deals + reverse-image search via the search tool), title/recall/VIN/mileage mismatch, seller-message flags |
| Negotiate | 3 | Today's coach moves server-side into OfferThread; persona/tone presets; nothing auto-sends |
| Inventory & Recon | 3 | Parts est. vs actual, task checklists, before/after photos |
| Relist / cross-post helper | 3 | Per-platform title, description, price ladder, photo checklist, shipping quote, price-drop schedule — all copy-ready |
| Books | 3 | P&L per item and overall, capital tied up, days to flip, ROI by vertical/source, mileage log, CSV export with expense categories |
| Route planner | 3 | Batch pickups, total drive time/cost |
| Accuracy loop | 4 | Sold price vs estimate per vertical → adjustment factors fed back into the pack's math |
| Alerts (email + push) | 4 | Price drops, high-scoring forwarded alerts, stale inventory; push via Expo for the app |
| Shareable deal report | 3 | Extends today's share cards: read-only link + PDF for partners/lenders/buyers; owner chooses what's included |
| Command bar (⌘K) | 4 | Natural language → tool registry |
| Free public "Is this a good deal?" page | 4 | Rate-limited single check, SEO; teaser-level output, signup to save |

---

## 7. Entitlements and pricing hooks

Plans are bundles of `Entitlement` rows written by the Stripe webhook (and RevenueCat for the app). Code checks entitlements, never plan names:
- **Today:** `appraisals.unlock_per_result` (everyone) and `appraisals.unlimited` (Pro).
- **Later tier hooks:** `repricing.frequency`, `sources.paid` (MarketCheck/Keepa/VinAudit/RentCast), `seats`, `budget.monthlyCents`.

Pro stays $30/mo.

---

## 8. Migration plan (no downtime)

1. **Additive Prisma migrations only** (new tables, nullable columns). Prisma stays pinned at 6.19.3.
2. **Results → Analyses.** New appraisals write a Deal + Analysis in Postgres *and* keep the Redis `lb_result` key during a transition window, so `/api/result/:id`, unlocks, the Stripe webhook, share cards and the mobile app keep working. `Analysis.legacyResultId` maps old ids.
3. **Backfill:** signed-in users' Redis results (those with `userId`) → Deals + Analyses. Anonymous results stay in Redis. On sign-in, the browser's "My deals" ids (localStorage) and the app's are **claimed** into the account (`POST /api/deals/claim`, only ids the device already holds).
4. **Unlocks:** `markPaid` writes `Analysis.unlockedAt` and the Redis flag. Once traffic has moved, `/api/result/:id` reads Postgres first.
5. **Remove the Redis result path** after ~30 days (paid Redis results have 1-year TTLs; backfill those first).
6. **Mobile app:** same endpoints; adds a Deals tab in Phase 1.

---

## 9. Folder structure

```
app/
  (os)/board/  deals/[id]/  inventory/  books/  settings/     -- new pages (Phase 1+)
  api/
    deals/  deals/[id]/  deals/[id]/analyze/  deals/[id]/transition/  deals/claim/
    intake/share/  intake/email/  intake/csv/
    comps/  vin/[vin]/  route/  books/export/
    tools/[name]/  command/  cron/[job]/
    appraise/ extract/ listing/ negotiate/ share/ result/[id]/ unlock/ …   -- existing, kept
lib/
  ai/  search/  sources/  verticals/  tools/  os/(states, score, events)  storage/
  …existing (auth, appLogin, dealMath → verticals/*/math, lockedResults, shares, …)
prisma/schema.prisma
scripts/eval/
mobile/
```

Photos and screenshots go to object storage: **Vercel Blob** (simplest on Vercel) or **Cloudflare R2** (no egress fees). Private by default, signed URLs, EXIF stripped on upload.

---

## 10. Phased roadmap

**Phase 1 — foundation**
- Entitlements, Deal / DealEvent / Analysis / Photo / UsageEvent / SourceCache schema + migrations.
- `lib/ai` provider abstraction, Anthropic provider wired first (no behavior change), Qwen provider, `lib/search` with Tavily, zod + retry, budget + usage logging.
- Eval harness.
- Deal persistence: every appraisal is a Deal. Claim flow. Deal Board (kanban + table) on web, Deals tab in the app.
- Photo storage.
- Per-user rate limits on every AI/source route.
- Signups: Alibaba Cloud Model Studio, Tavily, Vercel Blob or R2.

**Phase 2 — data, math, risk, intake**
- NHTSA (vPIC, recalls, complaints), eBay Browse, maps.
- Fee tables, flip calculator per pack.
- Risk & scam check. VIN analyze path.
- PWA share target, email forwarding (Postmark inbound), CSV import.
- Optional adapters behind flags.
- Signups: eBay developer, Mapbox/Google, Postmark.

**Phase 3 — operate**
- Negotiate (server-side threads), Inventory & Recon, Books + CSV export, Relist helper, route planner.
- Real-estate pack (RentCast), shipping quotes (Shippo/EasyPost), shareable reports/PDF.

**Phase 4 — agents**
- Tool registry exposed to the model; command bar.
- Background jobs (Inngest), alerts (email + Expo push).
- Accuracy loop; public "Is this a good deal?" page.

Each phase ends deployable on Vercel, with its new env vars, signups and setup steps listed.

---

## 11. New dependencies (each needs your OK)

- **`openai`**: the Qwen OpenAI-compatible client, as specified.
- **`zod`**: schema validation for AI JSON, tool inputs and API bodies.
- **Phase 2–4:** `@vercel/blob` (or the S3 client for R2), an Inngest SDK, a PDF renderer for reports.
- **TypeScript dev tooling**, only if you pick option (b) in §0.

---

## 12. Decisions needed before Phase 1

1. **Accounts/DB:** keep Railway Postgres + Prisma + our sessions (recommended), or migrate to Supabase / Clerk + Neon.
2. **Free tier:** keep pay-per-result (current), or bring back 3 free appraisals.
3. **TypeScript for new web `lib/` code:** yes (gradual) or no (JS + JSDoc).
4. **Styling:** keep the current inline system (recommended), or adopt Tailwind.
5. **Default AI provider:** Qwen as default from day one, or Anthropic default until Qwen passes the eval gate (recommended).
6. **Search provider:** Tavily (recommended), Brave or Serper.
7. **Photo storage:** Vercel Blob or Cloudflare R2.
8. **Background jobs:** Vercel Cron (may need the Pro plan) or Inngest.

---

## 13. Phase 1 — what shipped, and setup

**Decisions taken (§12):** keep Railway Postgres + Prisma + magic-link sessions · keep pay-per-result ($5) + Pro · TypeScript for new `lib/` code only · keep the inline style system · Anthropic stays the default provider until Qwen passes the eval · Tavily as the search adapter · Vercel Blob for photos · Inngest for background jobs (first needed in Phase 4).

**Built**
- Schema: `Entitlement`, `Deal`, `DealEvent`, `Analysis` (versioned), `Photo`, `UsageEvent`, `SourceCache` — migration `20261209120000_os_phase1`, additive only.
- `lib/ai`: one entry point (`complete` / `completeJson`), task → provider/model router, Anthropic + Qwen providers, zod validation with one corrective retry, monthly budgets, per-call usage + cost logging. Extraction, item/salvage research, the vehicle analysis and the negotiation coach all run through it. With the defaults, behavior is unchanged (Anthropic + native search).
- `lib/search`: Tavily / Brave / Serper adapters behind `web_search`, 24h cache.
- Deals: every signed-in research run becomes a Deal + Analysis; unlocks mirror onto it; "My deals" on a device is claimed into the account at sign-in; the state machine with the agent guardrail.
- Deal Board at `/board` (kanban + table, drag to move, track a Watching listing) and a Deals tab in the mobile app (on top of the mobile step-1 work).
- Private photo storage for signed-in vehicle deals.
- Per-user rate limits added to extract, negotiate, deals and claim.
- Eval harness: `/api/dev/eval` + `scripts/eval/run.mjs` + starter cases.

**Not in Phase 1 (moved or still open)**
- Real eval cases: `scripts/eval/cases.json` has 6 starter listings without known sale prices. Replace them with ~30 real ones before judging Qwen.
- The Qwen provider is written but **untested against the live API** (no key yet). The eval is how it gets tested.
- Analyses still mirror Redis results; reading results from Postgres first (§8 step 4) and removing the Redis path (step 5) come later.

**Setup to deploy Phase 1**
1. Apply the migration to production: `DATABASE_URL=<railway url> npx prisma migrate deploy` (or with the URL in `.env`). The app fails soft without it, but deals, budgets and usage logging won't work and errors will be logged.
2. Vercel env (optional — leaving all of these unset keeps today's behavior):
   - `BLOB_READ_WRITE_TOKEN` — add a Blob store in the Vercel project (Storage → Blob); Vercel sets it.
   - `AI_BUDGET_MONTHLY_USD`, `AI_BUDGET_USER_PRO_USD` (default 30).
   - Leave `EVAL_SECRET` unset in production.
3. For the Qwen eval (local only): create an Alibaba Cloud account → Model Studio → a workspace in **US (Virginia)** → API key. Set `QWEN_API_KEY`, `QWEN_BASE_URL`; sign up at tavily.com and set `TAVILY_API_KEY`; set `EVAL_SECRET`; run `EVAL_SECRET=… node scripts/eval/run.mjs`.
4. Privacy policy: add Alibaba Cloud as a processor before turning Qwen on for real users.
5. Mobile: the Deals tab ships with the next EAS build.

**New env vars:** `AI_PROVIDER`, `AI_PROVIDER_<TASK>`, `ANTHROPIC_MODEL_TEXT|FAST|VISION`, `QWEN_API_KEY`, `QWEN_BASE_URL`, `QWEN_MODEL_TEXT|VISION|FAST`, `SEARCH_PROVIDER`, `TAVILY_API_KEY`, `BRAVE_API_KEY`, `SERPER_API_KEY`, `AI_BUDGET_MONTHLY_USD`, `AI_BUDGET_USER_PRO_USD`, `AI_BUDGET_USER_FREE_USD`, `BLOB_READ_WRITE_TOKEN`, `EVAL_SECRET` (documented in `.env.example`).

**New dependencies:** `openai`, `zod`, `@vercel/blob`; dev: `typescript`, `@types/node`, `@types/react`.

## 14. Phase 2 — what shipped, and setup

- VIN decode + recalls/complaints (NHTSA, free, no key): `/api/vin/:vin`, the car form's Check button, deterministic `vin_check` flags in the vehicle analysis, and "Enrich" on a deal.
- Risk & scam check per deal (`/api/deals/:id/risk`, saved as an `Analysis` of kind `risk`).
- Flip calculator with per-channel fee tables (`lib/sources/fees.ts`, `lib/os/flip.ts`).
- eBay comps, Mapbox distance, home location (Settings).
- Intake: PWA share target (`/share-target`), email forwarding (Postmark → `/api/intake/email`), CSV import (`/api/intake/csv`). All land as Watching deals, deduped by link.

**New env vars:** `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET`, `MAPBOX_TOKEN`, `INBOUND_ADDRESS`, `INBOUND_WEBHOOK_SECRET` (all optional).
**Signups:** eBay developer (production keyset), Mapbox, Postmark (inbound stream; webhook `https://<domain>/api/intake/email` with basic auth `user:<INBOUND_WEBHOOK_SECRET>`; an MX record for the inbound domain).

## 15. Phase 3 (part 1) — the OS workspace, and setup

A signed-in workspace at `/os` (`app/os/layout.jsx` → `OsShell` in `app/os/ui.jsx`): sidebar on desktop, icon tabs on phones.

- **Overview** (now `/os/overview` — the Finder took `/os`, see §16; `GET /api/os/overview`): profit this month / year, money tied up in inventory, average days to sell, pipeline counts, a "needs attention" list (listed 30+ days, bought with no purchase price, recon done but not listed), recent activity.
- **Deals** (`/os/deals`): the board moved here (`/board` redirects). "Track a listing" reads a Facebook Marketplace link through the link scan and creates a Watching deal with its title, price, location, description and photos (`POST /api/deals { scan: true, url }`); other links are saved as-is.
- **Deal page** (`/os/deals/:id`; `/deals/:id` redirects): adds Money (the deal's ledger, totals, plan vs actual against the flip calculator), Listing (list price + platform → what you'd clear after fees), a Recon checklist with per-vertical presets, and "Listing link" (load details from a Marketplace link into an existing deal: `POST /api/deals/:id/scan`).
- **Inventory** (`/os/inventory`): acquired / recon / listed deals — cost basis, days held, recon progress, list price, "would clear".
- **Books** (`/os/books`, `GET /api/os/books?year=&format=csv`): P&L by the month each deal sold, by vertical, per sold deal; CSV export of the ledger (formula-injection safe).
- **Settings** (`/os/settings`): home location, forwarding address, CSV import.

Money model (`lib/os/books.ts`): every dollar is a `LedgerEntry` (integer cents, `kind` from `LEDGER_KINDS`: cost of goods, selling costs, sale, refund). Moving a deal to **acquired** asks what you paid (→ `purchase` entry, `acquiredAt`); **listed** asks list price + platform (`listedAt`, `listPriceCents`, `listedOn`); **sold** asks the sale price (→ `sale` entry, `soldAt`, `soldCents`) and logs selling fees — the user's figure, or estimated from the platform's fee table. Profit is only ever computed from the ledger, so it's exactly what the user logged. Nothing here contacts anyone or lists anything; it records what the user did.

Link scan (`lib/os/linkScan.ts`): the one implementation behind `/api/listing`, deal creation and deal re-scans — same vendor (ScrapeCreators), same gate (`LINK_SCAN_MODE`), same limits and daily credit budget.

Mobile: the Deals tab has "Track a listing" (same `POST /api/deals { scan: true }`).

**Migration:** `prisma/migrations/20261221120000_os_phase3` (Deal acquired/listed/sold columns + `recon`, new `LedgerEntry`). Production needs `npx prisma migrate deploy` (phase 1, 2 and 3 migrations are all pending there) before or right after deploying.
**New env vars / signups:** none.
**Still to do in Phase 3:** server-side negotiation threads, relist helper, route planner, real-estate pack, shipping quotes, PDF reports.


## 16. The Finder — `/os` home

The workspace landing page: find underpriced Facebook Marketplace listings yourself, paste them in, and see whether they're worth flipping. Paste-only — Lowballer never loads the Facebook page, logs in, or contacts sellers.

- **Saved searches** (`SavedSearch`): keyword, category, price range, location, radius. "Open in Marketplace" opens the search on facebook.com in a new tab. The URL is built in one place, `lib/finder/marketplaceUrl.ts`, which also returns which filters it could NOT put in the link. Meta publishes no Marketplace URL reference; the format (`/marketplace/<city>/search/?query=&minPrice=&maxPrice=…`) is community-observed and can change. **Not settable by URL:** ZIP, radius, a category together with a keyword (categories only for electronics / furniture / vehicles, and only without a keyword), and the location when you haven't set a Marketplace city (Facebook then uses your own location).
- **Import** (`POST /api/finder/listings`): link + pasted text → `lib/finder/parse.ts` fills title / price / location / condition / description / category; you correct them. Duplicates are caught by canonical listing URL (Facebook item links normalize to `facebook.com/marketplace/item/<id>/`; others drop query + hash) → 409 with the existing deal. Each import is a `Deal` (`sourceType: "finder_paste"`).
- **Resale value** (`lib/finder/math.ts`): comps you enter (`Deal.comps`); the median is the resale value. Optional eBay lookup through the official Browse API (`lib/sources/ebay.ts`, `EBAY_CLIENT_ID`/`_SECRET`) adds ACTIVE ASKING prices, labeled as such and discounted by `activeDiscount` (default 15%) before they count. "eBay sold listings" opens eBay's own sold search in a new tab. Confidence: high = 5+ of your comps and a tight spread; medium = 3+ of yours or 5+ total; else low. No comps → "Needs pricing" — a value is never invented.
- **Deal math** (pure, unit-tested): fee = resale × fee% + fixed fee; profit = resale − price − fee − shipping − travel − repairs; ROI = profit ÷ cash in. Max offer = the highest whole-dollar price that clears BOTH min profit and min ROI (and your max buy); opening offer = `openingPct` (75%) of max, never above asking.
- **Labels:** Great deal (clears both at asking); Lowball opportunity (doesn't, but max offer ≥ `lowballFloor` (60%) of asking); Pass. Risk warnings are separate (`lib/finder/warnings.ts`): far below comps, deposit requested, shipping only, vague description, locked phone, missing title (vehicles), no serial (pricey electronics/tools).
- **Statuses** map onto deal states (`lib/finder/status.ts`): New = watching/analyzed, Contacted, Offer sent = offer_sent/negotiating, Bought = won/acquired/recon, Listed, Sold = sold/closed, Passed = lost. Changing status walks the state machine; Bought/Sold record the real prices in the ledger (`onTransition`) and snapshot the estimate at purchase, so the card shows estimate vs actual. "Actual profit this month" comes from Books.
- **Offer message** (`lib/finder/message.ts`): a template you edit and copy. You send it yourself.
- **Sample data:** `POST /api/finder/sample` adds 7 listings + 2 searches marked SAMPLE (`Deal.sample`); `DELETE` removes them in one click.
- **Settings** (`User.finder`, `/os/settings`): location, categories, max buy, min profit ($40), min ROI (40%), fees (13.25% + $0.40), default costs, eBay discount, opening %, lowball floor.
- **`ListingSource`** (`lib/finder/sources.ts`): the interface a future authorized listing feed would implement; today the only source is manual paste.

APIs (signed in, own data only): `GET /api/finder`, `PUT /api/finder/settings`, `POST /api/finder/listings`, `PATCH /api/finder/listings/:id`, `POST /api/finder/listings/:id/status`, `POST /api/finder/listings/:id/ebay` (30/hr), `POST|DELETE /api/finder/sample`, `POST /api/finder/searches`, `DELETE /api/finder/searches/:id`.

**Migration:** `prisma/migrations/20261222120000_finder` (Deal `category`, `comps`, `costs`, `sample`; User `finder`; `SavedSearch`). Production needs `npx prisma migrate deploy`.
**Env vars:** none new. `EBAY_CLIENT_ID` / `EBAY_CLIENT_SECRET` (optional) turn on the eBay asking-price lookup.
**Tests:** `npm test` (Node's built-in runner, `lib/finder/*.test.ts`).
