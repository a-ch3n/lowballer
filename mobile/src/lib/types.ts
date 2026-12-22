/* Shapes of the Lowballer API responses the app reads. The server is the
   source of truth (see the web repo's CLAUDE.md); these mirror it. */

export type Mode = 'car' | 'item' | 'salvage';

export type Photo = { data: string; type: string; uri?: string };

export type Me = {
  email: string | null;
  pro: boolean;
  configured: boolean;
  linkScan: 'on' | 'pro_only' | 'off';
  freePreviews: { total: number; left: number }; // one free full appraisal, then Pro
};

export type CarInputs = {
  year: string; make: string; model: string; trim: string; mileage: string;
  asking: string; location: string; seller: 'private' | 'dealer'; issues: string; desc: string;
};
export type ItemInputs = { name: string; brand: string; condition: string; asking: string; issues: string; desc: string };
export type SalvageInputs = {
  year: string; make: string; model: string; trim: string; mileage: string;
  damage: string; runs: string; title: string; bid: string; towing: string; desc: string;
};

export type Offer = { open: number; target: number; walk: number };
export type Verdict = { key: 'good' | 'fair' | 'bad'; label: string; note: string };
export type Deal = {
  offer: Offer | null;
  verdict: Verdict | null;
  asking: number;
  salCalc?: { maxBid: number; profit: number; targetProfit: number; resale: number; totalIn: number; repMid: number } | null;
  flipCalc?: { bestNet: number; bestChannel: string; profitAtAsking: number; roiAtAsking: number | null } | null;
};

export type RedFlag = { flag: string; severity: 'high' | 'medium' | 'low'; source: string; evidence: string; quote?: string };
export type Comp = { source: string; desc: string; price: number; url?: string };
export type VehicleAnalysis = {
  verdict: 'steal' | 'fair' | 'overpriced' | 'money_pit';
  deal_score: number;
  reason: string;
  condition_summary?: string;
  asking_vs_market_pct?: number | null;
  market_value: { low: number; mid: number; high: number; dealer_retail?: number | null; basis: string; comps: Comp[]; notes?: string };
  red_flags: RedFlag[];
  repair_estimate: {
    items: { item: string; parts_low: number; parts_high: number; labor_low: number; labor_high: number; likely: string }[];
    total_low: number; total_high: number; notes?: string;
  };
  flip_potential: { resale_low: number; resale_high: number; net_profit_low: number; net_profit_high: number; days_to_sell: number; decision: 'go' | 'no_go'; decision_reason: string };
  inspection_checklist: { item: string; why: string; category: string }[];
};

export type Teaser = {
  verdict?: VehicleAnalysis['verdict'];
  deal_score?: number;
  flags?: number;
  highFlags?: number;
  comps?: number;
  repairs?: number;
  checklist?: number;
};

export type ResultResponse =
  | { paid: true; mode: Mode; result: any; inputs: Record<string, any> | null; deal: Deal | null }
  | { locked: true; mode: Mode; teaser: Teaser; inputs: Record<string, any> | null };

export type AppraiseResponse = {
  locked?: boolean;
  resultId: string | null;
  pro: boolean;
};

export type ListingResponse = {
  listing: { url: string; title: string; price: number | null; location: string; sold: boolean; pending: boolean; photoCount: number };
  text: string;
  images: Photo[];
  photosSkipped: number;
  cached: boolean;
};

/** A tracked deal on the board (GET /api/deals). Money in cents.
 *  (`Deal` above is the offer math for one result.) */
export type DealState =
  | 'watching' | 'analyzed' | 'contacted' | 'offer_sent' | 'negotiating' | 'won' | 'lost'
  | 'acquired' | 'reconditioning' | 'listed' | 'sold' | 'closed';

export type BoardDeal = {
  id: string;
  vertical: 'car' | 'salvage' | 'goods' | 'realestate';
  state: DealState;
  next: DealState[];
  title: string;
  sourceUrl: string | null;
  askingCents: number | null;
  score: {
    dealScore?: number | null;
    verdict?: 'good' | 'fair' | 'bad' | null;
    verdictLabel?: string | null;
    targetCents?: number | null;
    maxBidCents?: number | null;
  } | null;
  resultId: string | null;
  locked: boolean | null;
  updatedAt: string;
};
