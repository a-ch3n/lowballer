import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { C } from '@/constants/theme';

/** The deal score as a half-dial with a needle — the web's Gauge. */
export function Gauge({ value, color, label = 'Deal score', size = 150 }: { value: number; color: string; label?: string; size?: number }) {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  const len = Math.PI * 50; // half-circle, r = 50
  const ang = Math.PI * (1 - v / 100);
  return (
    <View style={{ width: size, alignItems: 'center' }}>
      <Svg width={size} height={(size * 68) / 120} viewBox="0 0 120 68">
        <Path d="M10 60 A50 50 0 0 1 110 60" fill="none" stroke={C.line2} strokeWidth={10} strokeLinecap="round" />
        <Path d="M10 60 A50 50 0 0 1 110 60" fill="none" stroke={color} strokeWidth={10} strokeLinecap="round" strokeDasharray={`${(v / 100) * len} ${len}`} />
        <Line x1={60} y1={60} x2={60 + 36 * Math.cos(ang)} y2={60 - 36 * Math.sin(ang)} stroke={C.ink} strokeWidth={2.5} strokeLinecap="round" />
        <Circle cx={60} cy={60} r={4.5} fill={C.ink} />
      </Svg>
      <Text style={[styles.val, { color }]}>
        {Math.round(v)}
        <Text style={styles.of}>/100</Text>
      </Text>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  val: { fontSize: 30, fontWeight: '800', letterSpacing: -0.5, marginTop: -4, fontVariant: ['tabular-nums'] },
  of: { fontSize: 13, color: C.sub, fontWeight: '500' },
  label: { color: C.sub, fontSize: 11, fontWeight: '600', letterSpacing: 1.2, textTransform: 'uppercase', marginTop: 2 },
});
