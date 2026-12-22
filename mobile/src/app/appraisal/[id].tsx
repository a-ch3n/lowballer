import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { Gauge } from '@/components/Gauge';
import { PriceRange } from '@/components/PriceRange';
import { Button, Card, Chip, Note, Row, T } from '@/components/ui';
import { C, Radius, Space } from '@/constants/theme';
import { api, API_URL, type ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmt, plural, range } from '@/lib/format';
import type { Deal, Mode, ResultResponse, Teaser, VehicleAnalysis } from '@/lib/types';

const VERDICT_UI: Record<VehicleAnalysis['verdict'], { label: string; color: string }> = {
  steal: { label: 'Steal', color: C.green },
  fair: { label: 'Fair price', color: C.accentText },
  overpriced: { label: 'Overpriced', color: C.amber },
  money_pit: { label: 'Money pit', color: C.red },
};
const DEAL_COLOR = { good: C.green, fair: C.amber, bad: C.red } as const;
const SEV = { high: C.red, medium: C.amber, low: C.sub } as const;

/* One appraisal: the locked teaser (free appraisal or Pro to open it), or
   the full result. Always read from the server, so Pro bought on the web
   shows up on refresh. */
export default function AppraisalScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me, refresh: refreshMe } = useAuth();
  const [freeBusy, setFreeBusy] = useState(false);
  const [freeNote, setFreeNote] = useState<string | null>(null);
  const [data, setData] = useState<ResultResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let live = true;
    api<ResultResponse>(`/api/result/${encodeURIComponent(id)}`)
      .then((d) => {
        if (!live) return;
        setData(d);
        setError(null);
      })
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [id, nonce]);

  const load = () => {
    setLoading(true);
    setNonce((n) => n + 1);
  };

  // Spends the account's free appraisal on this result.
  async function spendFree() {
    setFreeBusy(true);
    setFreeNote(null);
    try {
      await api('/api/free-preview', { body: { resultId: id } });
      await refreshMe();
      load();
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 402) await refreshMe();
      setFreeNote(err.message);
    }
    setFreeBusy(false);
  }

  // US storefront: Pro happens on lowballer.org (in-app purchase is a
  // later step). Coming back from the browser re-reads the result.
  async function openWeb(path: string) {
    await WebBrowser.openBrowserAsync(`${API_URL}${path}`, { controlsColor: C.accentText, toolbarColor: C.bg });
    load();
    await refreshMe();
  }

  if (!data) {
    return (
      <View style={styles.center}>
        {loading ? <ActivityIndicator color={C.accentText} size="large" /> : <Note tone="warn">{error}</Note>}
        {!loading && <Button label="Try again" kind="ghost" onPress={load} />}
      </View>
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: C.bg }}
      contentContainerStyle={{ padding: Space.lg, gap: Space.lg, paddingBottom: 48 }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={C.accentText} />}>
      {'locked' in data ? (
        <Locked mode={data.mode} teaser={data.teaser} inputs={data.inputs} freeLeft={me?.freePreviews?.left ?? 0} freeBusy={freeBusy} freeNote={freeNote} onFree={spendFree} onPro={() => openWeb('/')} />
      ) : data.mode === 'car' ? (
        <CarResult a={data.result as VehicleAnalysis} deal={data.deal} inputs={data.inputs?.car ?? {}} />
      ) : (
        <OtherResult mode={data.mode} r={data.result} deal={data.deal} inputs={data.inputs ?? {}} />
      )}
      <Note>AI-generated estimates from live web search — they can be wrong. Verify the item and its history in person before you pay.</Note>
    </ScrollView>
  );
}

// ---------- locked ----------
function Locked({ mode, teaser: t, inputs, freeLeft, freeBusy, freeNote, onFree, onPro }: {
  mode: Mode; teaser: Teaser; inputs: Record<string, any> | null; freeLeft: number; freeBusy: boolean; freeNote: string | null; onFree: () => void; onPro: () => void;
}) {
  const ui = mode === 'car' && t.verdict ? VERDICT_UI[t.verdict] : null;
  const title = titleOf(mode, inputs ?? {});
  const chips =
    mode === 'car'
      ? [plural(t.flags ?? 0, 'red flag') + (t.highFlags ? ` · ${t.highFlags} high` : ''), plural(t.comps ?? 0, 'market comp'), plural(t.repairs ?? 0, 'repair item'), `${t.checklist ?? 0}-point checklist`]
      : mode === 'salvage'
      ? [plural(t.comps ?? 0, 'comp'), plural(t.repairs ?? 0, 'repair item')]
      : [plural(t.comps ?? 0, 'sold comp')];
  const perks =
    mode === 'car'
      ? ['Your exact lowball — open, target, walk-away', 'Every red flag with the evidence', 'Market value with live comp links', 'Itemized repairs + flip math', 'Inspection checklist for this model']
      : mode === 'salvage'
      ? ['Your max bid at your target profit', 'Clean vs rebuilt-title value', 'Itemized repair estimate']
      : ['Your exact lowball offer', 'eBay sold comps + flip profit'];
  return (
    <>
      <Card style={{ gap: Space.md }}>
        {title ? <T kind="sub">{title}</T> : null}
        {ui ? (
          <View style={styles.heroTop}>
            <Gauge value={t.deal_score ?? 0} color={ui.color} size={128} />
            <View style={{ flex: 1, gap: 6 }}>
              <Badge label={ui.label} color={ui.color} />
              <T kind="label" style={{ marginTop: 6 }}>Your lowball</T>
              <View style={styles.blurNum} />
              <T kind="sub">Your appraisal is ready.</T>
            </View>
          </View>
        ) : (
          <T kind="h2">Your {mode === 'salvage' ? 'flip check' : 'appraisal'} is ready.</T>
        )}
        <Chips items={chips} />
      </Card>
      <Card style={{ gap: Space.md, borderColor: C.accent }}>
        <T kind="h2">See the full {mode === 'salvage' ? 'flip check' : 'appraisal'}</T>
        {perks.map((p) => (
          <T key={p} kind="body" style={{ color: C.ink }}>
            <T style={{ color: C.accentText, fontWeight: '800' }}>✓ </T>
            {p}
          </T>
        ))}
        {freeLeft > 0 ? (
          <>
            <Button label={freeBusy ? 'Opening…' : 'See it free — use my free appraisal'} onPress={onFree} disabled={freeBusy} />
            <Button label="Or go Pro — unlimited for $30/mo" kind="ghost" onPress={onPro} />
          </>
        ) : (
          <>
            <Button label="Go Pro — unlimited for $30/mo" onPress={onPro} />
            <Note>You’ve used your free appraisal. Checkout opens on lowballer.org (secured by Stripe). Pull down here when you’re back.</Note>
          </>
        )}
        {freeNote ? <Note tone="warn">{freeNote}</Note> : null}
      </Card>
    </>
  );
}

// ---------- car ----------
function CarResult({ a, deal, inputs }: { a: VehicleAnalysis; deal: Deal | null; inputs: Record<string, any> }) {
  const ui = VERDICT_UI[a.verdict] ?? VERDICT_UI.fair;
  const offer = deal?.offer ?? null;
  const asking = deal?.asking ?? Number(inputs.asking);
  const mv = a.market_value;
  const ra = a.repair_estimate;
  const fp = a.flip_potential;
  const high = a.red_flags.filter((f) => f.severity === 'high').length;
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const done = Object.values(checked).filter(Boolean).length;
  const carChips = [
    [inputs.year, inputs.make, inputs.model, inputs.trim].filter(Boolean).join(' '),
    inputs.mileage ? `${Number(inputs.mileage).toLocaleString('en-US')} mi` : '',
    inputs.seller === 'dealer' ? 'Dealer' : 'Private seller',
    inputs.location || '',
  ].filter(Boolean);

  return (
    <>
      <Card style={{ gap: Space.md }}>
        <View style={styles.heroTop}>
          <Gauge value={a.deal_score} color={ui.color} size={128} />
          <View style={{ flex: 1, gap: 6 }}>
            <Badge label={ui.label} color={ui.color} />
            {offer && (
              <>
                <T kind="label" style={{ marginTop: 6 }}>Your lowball</T>
                <T kind="big" fit style={{ fontSize: 34 }}>{fmt(offer.target)}</T>
                <T kind="sub">open {fmt(offer.open)} · walk {fmt(offer.walk)}</T>
              </>
            )}
          </View>
        </View>
        <T kind="sub" style={{ fontSize: 14.5, lineHeight: 21 }}>{a.reason}</T>
        <Chips items={carChips} plain />
        <PriceRange low={mv.low} mid={mv.mid} high={mv.high} asking={asking} offer={offer?.target} />
        <View style={styles.chips}>
          <Chip label={a.red_flags.length ? `${plural(a.red_flags.length, 'red flag')}${high ? ` · ${high} high` : ''}` : 'no red flags'} color={a.red_flags.length ? SEV[a.red_flags[0].severity] : C.green} />
          <Chip label={`repairs ${ra.items.length ? range(ra.total_low, ra.total_high) : 'none expected'}`} />
          <Chip label={`flip: ${fp.decision === 'go' ? 'go' : 'no-go'}`} color={fp.decision === 'go' ? C.green : C.red} />
        </View>
        {high > 0 && offer && <Note tone="bad">The offer math only covers price and repairs. Resolve the high-severity red flags before offering anything.</Note>}
      </Card>

      {offer && <OfferGrid offer={offer} />}

      <Section title="Red flags" badge={String(a.red_flags.length)} open={a.red_flags.length > 0}>
        {a.red_flags.length === 0 ? (
          <T kind="sub">Nothing concerning stands out. That’s not a clean bill of health — still run the inspection checklist.</T>
        ) : (
          a.red_flags.map((f, i) => (
            <View key={i} style={[styles.flag, { borderLeftColor: SEV[f.severity] }]}>
              <T style={{ fontWeight: '700' }}>{f.flag}</T>
              {f.quote ? <T kind="sub" style={{ fontStyle: 'italic' }}>“{f.quote}”</T> : null}
              <T kind="sub">{f.evidence}</T>
            </View>
          ))
        )}
      </Section>

      <Section title="Market value">
        <Row l="Private low" v={fmt(mv.low)} />
        <Row l="Private mid" v={fmt(mv.mid)} bold />
        <Row l="Private high" v={fmt(mv.high)} />
        {mv.dealer_retail ? <Row l="Dealer retail" v={fmt(mv.dealer_retail)} /> : null}
        <Note>{mv.basis === 'live_comps' ? `Based on ${plural(mv.comps.length, 'live listing')} found by web search.` : 'No live listings found — an estimate from value guides.'}</Note>
        {mv.comps.map((c, i) => (
          <Pressable key={i} onPress={() => c.url && Linking.openURL(c.url)} style={styles.comp}>
            <View style={{ flex: 1 }}>
              <T style={{ color: C.accentText, fontSize: 13 }}>{c.source}</T>
              <T kind="sub">{c.desc}</T>
            </View>
            <T kind="mono">{fmt(c.price)}</T>
          </Pressable>
        ))}
      </Section>

      <Section title="Repair estimate" badge={ra.items.length ? range(ra.total_low, ra.total_high) : 'none'}>
        {ra.items.map((it, i) => (
          <View key={i} style={styles.comp}>
            <View style={{ flex: 1 }}>
              <T>{it.item}</T>
              <T kind="sub">parts {range(it.parts_low, it.parts_high)} · labor {range(it.labor_low, it.labor_high)}</T>
            </View>
            <T kind="mono">{range(it.parts_low + it.labor_low, it.parts_high + it.labor_high)}</T>
          </View>
        ))}
        {ra.notes ? <Note>{ra.notes}</Note> : null}
      </Section>

      <Section title="Flip potential" badge={fp.decision === 'go' ? 'Go' : 'No-go'}>
        <Row l="Resale after repairs" v={range(fp.resale_low, fp.resale_high)} />
        <Row l="Est. net profit" v={`${fmt(fp.net_profit_low)} to ${fmt(fp.net_profit_high)}`} bold color={fp.decision === 'go' ? C.green : C.red} />
        <Row l="Days to sell (guess)" v={`~${fp.days_to_sell}`} />
        <Note>{fp.decision_reason}</Note>
      </Section>

      <Section title="Inspection checklist" badge={`${done} / ${a.inspection_checklist.length}`}>
        {a.inspection_checklist.map((c, i) => (
          <Pressable key={i} onPress={() => setChecked((cur) => ({ ...cur, [i]: !cur[i] }))} style={styles.check} accessibilityRole="checkbox" accessibilityState={{ checked: !!checked[i] }}>
            <View style={[styles.box, checked[i] && { backgroundColor: C.accent, borderColor: C.accent }]}>{checked[i] ? <T style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>✓</T> : null}</View>
            <View style={{ flex: 1 }}>
              <T style={checked[i] ? { textDecorationLine: 'line-through', color: C.sub } : undefined}>{c.item}</T>
              <T kind="sub">{c.why}</T>
            </View>
          </Pressable>
        ))}
      </Section>
    </>
  );
}

// ---------- item / salvage ----------
function OtherResult({ mode, r, deal, inputs }: { mode: Mode; r: any; deal: Deal | null; inputs: Record<string, any> }) {
  const v = deal?.verdict;
  const color = v ? DEAL_COLOR[v.key] : C.accentText;
  return (
    <>
      <Card style={{ gap: Space.sm, borderLeftWidth: 4, borderLeftColor: color }}>
        <T kind="sub">{titleOf(mode, inputs)}</T>
        {v && <T style={{ color, fontSize: 28, fontWeight: '800', letterSpacing: -0.5 }}>{v.label}</T>}
        {v && <T kind="sub">{v.note}</T>}
        {mode === 'salvage' && deal?.salCalc && (
          <View style={{ marginTop: Space.sm }}>
            <T kind="label">Your max bid · hits {fmt(deal.salCalc.targetProfit)} target profit</T>
            <T kind="big" fit>{fmt(deal.salCalc.maxBid)}</T>
          </View>
        )}
      </Card>
      {deal?.offer && <OfferGrid offer={deal.offer} />}
      {mode === 'item' ? (
        <Section title="Resale values" open>
          <Row l="eBay sold (mid)" v={fmt(r.ebay_sold_mid)} bold />
          <Row l="eBay sold range" v={`${fmt(r.ebay_sold_low)} – ${fmt(r.ebay_sold_high)}`} />
          <Row l="FB Marketplace typical" v={fmt(r.fb_typical)} />
          <Row l="Retail new" v={fmt(r.retail_new)} />
          {deal?.flipCalc && <Row l={`Profit at asking · ${deal.flipCalc.bestChannel}`} v={fmt(deal.flipCalc.profitAtAsking)} bold color={deal.flipCalc.profitAtAsking >= 0 ? C.green : C.red} />}
          <Comps comps={r.comps} />
        </Section>
      ) : (
        <>
          <Section title="Value · clean vs rebuilt" open>
            <Row l="Clean-title value" v={fmt(r.clean_value)} />
            <Row l="Rebuilt-title resale" v={fmt(r.rebuilt_resale)} bold />
            <Row l="Similar salvage lots" v={fmt(r.salvage_comps_avg)} />
            {deal?.salCalc && <Row l="Projected profit at this bid" v={fmt(deal.salCalc.profit)} bold color={deal.salCalc.profit >= 0 ? C.green : C.red} />}
            <Comps comps={r.comps} />
          </Section>
          {r.repairs?.items?.length ? (
            <Section title="Parts + repairs" badge={range(r.repairs.total_low, r.repairs.total_high)}>
              {r.repairs.items.map((it: any, i: number) => (
                <Row key={i} l={it.item} v={fmt(it.total)} />
              ))}
            </Section>
          ) : null}
        </>
      )}
    </>
  );
}

// ---------- pieces ----------
function OfferGrid({ offer }: { offer: { open: number; target: number; walk: number } }) {
  const [copied, setCopied] = useState(false);
  return (
    <Card style={{ gap: Space.md }}>
      <T kind="label">Your offer</T>
      <View style={{ flexDirection: 'row', gap: Space.sm }}>
        {([['Open at', offer.open, false], ['Target', offer.target, true], ['Walk away', offer.walk, false]] as const).map(([l, v, on]) => (
          <View key={l} style={[styles.cell, on && { borderColor: C.accent, backgroundColor: 'rgba(46,91,255,0.08)' }]}>
            <T kind="label" style={{ fontSize: 10 }}>{l}</T>
            <T kind="mono" style={[{ fontSize: 17 }, on && { color: C.accentText }]}>{fmt(v)}</T>
          </View>
        ))}
      </View>
      <Button
        label={copied ? 'Copied ✓' : `Copy "Would you take ${fmt(offer.open)}?"`}
        kind="ghost"
        onPress={async () => {
          await Clipboard.setStringAsync(`Hi! Is this still available? I can pay cash and pick it up this week — would you take ${fmt(offer.open)}?`);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      />
    </Card>
  );
}

function Section({ title, badge, open: initial = false, children }: { title: string; badge?: string; open?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(initial);
  return (
    <Card style={{ padding: 0, overflow: 'hidden' }}>
      <Pressable onPress={() => setOpen((o) => !o)} style={styles.sectionHead} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: Space.sm, flex: 1 }}>
          <T kind="h2" style={{ fontSize: 16 }}>{title}</T>
          {badge ? <Chip label={badge} /> : null}
        </View>
        <T style={{ color: C.sub, fontSize: 20, transform: [{ rotate: open ? '90deg' : '0deg' }] }}>›</T>
      </Pressable>
      {open && <View style={{ paddingHorizontal: Space.lg, paddingBottom: Space.lg, gap: 4 }}>{children}</View>}
    </Card>
  );
}

function Comps({ comps }: { comps?: { source: string; desc: string; price: number }[] }) {
  if (!comps?.length) return null;
  return (
    <View style={{ marginTop: Space.sm }}>
      {comps.map((c, i) => (
        <View key={i} style={styles.comp}>
          <View style={{ flex: 1 }}>
            <T style={{ color: C.accentText, fontSize: 13 }}>{c.source}</T>
            <T kind="sub">{c.desc}</T>
          </View>
          <T kind="mono">{fmt(c.price)}</T>
        </View>
      ))}
    </View>
  );
}

function Badge({ label, color }: { label: string; color: string }) {
  return (
    <View style={{ alignSelf: 'flex-start', borderWidth: 1.5, borderColor: color, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 }}>
      <T style={{ color, fontWeight: '800', fontSize: 16 }}>{label}</T>
    </View>
  );
}

function Chips({ items, plain }: { items: string[]; plain?: boolean }) {
  return (
    <View style={styles.chips}>
      {items.map((c) => (plain ? <View key={c} style={styles.plainChip}><T style={{ fontSize: 12.5 }}>{c}</T></View> : <Chip key={c} label={c} />))}
    </View>
  );
}

function titleOf(mode: Mode, inputs: Record<string, any>): string {
  const i = mode === 'car' ? inputs.car ?? inputs : mode === 'item' ? inputs.item ?? inputs : inputs.sal ?? inputs;
  if (mode === 'item') return [i.brand, i.name].filter(Boolean).join(' ');
  return [i.year, i.make, i.model, i.trim].filter(Boolean).join(' ');
}

const styles = StyleSheet.create({
  center: { flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', gap: Space.lg, padding: Space.xl },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: Space.lg, flexWrap: 'wrap' },
  blurNum: { width: 130, height: 34, borderRadius: 10, backgroundColor: C.surface2, borderWidth: 1, borderColor: C.line2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  plainChip: { backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 },
  cell: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 12, borderRadius: Radius.md, borderWidth: 1, borderColor: C.line, backgroundColor: C.bg },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: Space.lg },
  flag: { borderLeftWidth: 3, borderRadius: 10, backgroundColor: C.bg, padding: Space.md, gap: 4, marginBottom: Space.sm },
  comp: { flexDirection: 'row', gap: Space.md, alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  check: { flexDirection: 'row', gap: Space.md, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  box: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: C.line2, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
});
