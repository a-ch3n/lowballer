import { StyleSheet, Text, View } from 'react-native';

import { C } from '@/constants/theme';
import { fmt } from '@/lib/format';

/** Where the asking price and your offer land against the market band —
 *  the web's PriceRange. */
export function PriceRange({ low, mid, high, asking, offer }: { low: number; mid?: number; high: number; asking?: number; offer?: number }) {
  if (!(low > 0 && high > 0)) return null;
  const vals = [low, high, asking, offer].filter((n): n is number => !!n && n > 0);
  const min = Math.min(...vals) * 0.95;
  const max = Math.max(...vals) * 1.05;
  const pct = (n: number) => ((n - min) / (max - min)) * 100;
  const tag = (n: number) => `${Math.min(80, Math.max(20, pct(n)))}%` as const; // keep labels on screen
  return (
    <View style={{ marginTop: 18 }}>
      {asking ? <Text style={[styles.tag, { left: tag(asking), top: 0, color: C.ink }]}>Asking {fmt(asking)}</Text> : null}
      <View style={styles.track}>
        <View style={[styles.band, { left: `${pct(low)}%`, width: `${pct(high) - pct(low)}%` }]} />
        {mid ? <View style={[styles.tick, { left: `${pct(mid)}%` }]} /> : null}
        {asking ? <View style={[styles.dot, { left: `${pct(asking)}%`, backgroundColor: C.ink }]} /> : null}
        {offer ? <View style={[styles.dot, styles.offerDot, { left: `${pct(offer)}%` }]} /> : null}
      </View>
      {offer ? <Text style={[styles.tag, { left: tag(offer), top: 44, color: C.accentText, fontWeight: '700' }]}>Your offer {fmt(offer)}</Text> : null}
      <Text style={styles.legend}>
        Market {fmt(low)} – {fmt(high)}{mid ? ` · mid ${fmt(mid)}` : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { marginTop: 22, height: 10, borderRadius: 99, backgroundColor: C.bg, borderWidth: 1, borderColor: C.line },
  band: { position: 'absolute', top: -1, bottom: -1, borderRadius: 99, backgroundColor: 'rgba(46,91,255,0.6)' },
  tick: { position: 'absolute', top: -4, width: 2, height: 16, marginLeft: -1, backgroundColor: C.ink, opacity: 0.55 },
  dot: { position: 'absolute', top: '50%', width: 14, height: 14, marginTop: -7, marginLeft: -7, borderRadius: 7, borderWidth: 2, borderColor: C.bg },
  offerDot: { backgroundColor: C.accent, shadowColor: C.accent, shadowOpacity: 0.6, shadowRadius: 6 },
  tag: { position: 'absolute', transform: [{ translateX: '-50%' }], fontSize: 11, fontVariant: ['tabular-nums'] },
  legend: { marginTop: 30, color: C.sub, fontSize: 11 },
});
