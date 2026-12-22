import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Platform, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, Chip, Note, Segmented, T, Tap } from '@/components/ui';
import { C, Space } from '@/constants/theme';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmt } from '@/lib/format';
import type { BoardDeal as Deal, DealState } from '@/lib/types';

/* Deals: the same board as lowballer.org/board, as a list. Moves are
   validated by the server's state machine; nothing here contacts a seller,
   bids or buys. */

const LABEL: Record<DealState, string> = {
  watching: 'Watching', analyzed: 'Analyzed', offer_sent: 'Offer sent', negotiating: 'Negotiating', won: 'Won', lost: 'Lost',
  acquired: 'Acquired', reconditioning: 'Recon', listed: 'Listed', sold: 'Sold', closed: 'Closed',
};
const VERDICT = { good: C.green, fair: C.amber, bad: C.red } as const;
const VERTICAL = { car: 'Car', salvage: 'Salvage', goods: 'Item', realestate: 'Property' } as const;
type Filter = 'open' | 'done' | 'all';
const isOpen = (s: DealState) => !['lost', 'sold', 'closed'].includes(s);
const cents = (v: number | null | undefined) => (v == null ? '—' : fmt(v / 100));

function DealRow({ d, onMove, onOpen }: { d: Deal; onMove: (d: Deal, to: DealState) => void; onOpen: (d: Deal) => void }) {
  const [moving, setMoving] = useState(false);
  const s = d.score || {};
  const yours = s.targetCents ?? s.maxBidCents;
  return (
    <Card style={{ gap: Space.sm }}>
      <Tap onPress={() => onOpen(d)} disabled={!d.resultId} accessibilityLabel={`Open ${d.title}`}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: Space.sm }}>
          <T kind="h2" style={{ flex: 1, fontSize: 16 }} numberOfLines={2}>{d.title}</T>
          <Chip label={VERTICAL[d.vertical] || d.vertical} />
        </View>
        <View style={{ flexDirection: 'row', gap: Space.md, marginTop: 6, flexWrap: 'wrap' }}>
          <T kind="sub">ask {cents(d.askingCents)}</T>
          {!d.locked && yours != null && <T kind="sub" style={{ color: C.accentText }}>{s.maxBidCents != null ? 'max bid' : 'offer'} {cents(yours)}</T>}
          {d.locked ? (
            <T kind="sub" style={{ color: C.amber }}>Locked</T>
          ) : s.verdictLabel ? (
            <T kind="sub" style={{ color: (s.verdict && VERDICT[s.verdict]) || C.sub }}>{s.verdictLabel}</T>
          ) : null}
        </View>
      </Tap>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Chip label={LABEL[d.state]} color={C.accentText} />
        {d.next.length > 0 && (
          <Tap onPress={() => setMoving((m) => !m)} accessibilityLabel="Move deal">
            <T kind="sub" style={{ color: C.ink, fontWeight: '600' }}>{moving ? 'Cancel' : 'Move…'}</T>
          </Tap>
        )}
      </View>
      {moving && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm }}>
          {d.next.map((to) => (
            <Button key={to} kind="ghost" label={LABEL[to]} onPress={() => { setMoving(false); onMove(d, to); }} style={{ paddingVertical: 8, paddingHorizontal: 12 }} />
          ))}
        </View>
      )}
    </Card>
  );
}

export default function DealsScreen() {
  const router = useRouter();
  const { me } = useAuth();
  const [deals, setDeals] = useState<Deal[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<Filter>('open');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!me.email) { setDeals([]); return; }
    setLoading(true);
    try {
      const r = await api<{ deals: Deal[] }>('/api/deals');
      setDeals(r.deals);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [me.email]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function move(d: Deal, to: DealState) {
    const prev = deals;
    setDeals((cur) => cur?.map((x) => (x.id === d.id ? { ...x, state: to } : x)) ?? null);
    try {
      const r = await api<{ next: DealState[] }>(`/api/deals/${d.id}`, { method: 'PATCH', body: { state: to } });
      setDeals((cur) => cur?.map((x) => (x.id === d.id ? { ...x, state: to, next: r.next } : x)) ?? null);
    } catch (e) {
      setDeals(prev);
      setError(e instanceof ApiError ? `Couldn't move “${d.title}”: ${e.message}` : (e as Error).message);
    }
  }

  const shown = useMemo(
    () => (deals || []).filter((d) => (filter === 'all' ? true : filter === 'open' ? isOpen(d.state) : !isOpen(d.state))),
    [deals, filter]
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ padding: Space.lg, gap: Space.md, paddingTop: Platform.OS === 'web' ? 72 : Space.lg }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={C.accentText} />}>
        <T kind="title">Deals</T>
        {!me.email ? (
          <Card style={{ gap: Space.md }}>
            <T kind="body">Sign in to keep every appraisal as a deal and track it from first look to sold.</T>
            <Button label="Sign in" onPress={() => router.push('/account')} />
          </Card>
        ) : (
          <>
            <Segmented value={filter} options={[['open', 'Open'], ['done', 'Done'], ['all', 'All']]} onChange={setFilter} />
            {error && <Note tone="bad">{error}</Note>}
            {deals && !shown.length && (
              <Note>{filter === 'open' ? 'No open deals. Every appraisal you run while signed in lands here.' : 'Nothing here yet.'}</Note>
            )}
            {shown.map((d) => (
              <DealRow key={d.id} d={d} onMove={move} onOpen={(x) => x.resultId && router.push(`/appraisal/${x.resultId}`)} />
            ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
