import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { C, Radius, Space } from '@/constants/theme';

/* Building blocks shared by every screen. Minimal, lots of air, and a small
   press-in scale on anything tappable (the app's version of the web's
   hover micro-interactions). */

export function T({ children, style, kind = 'body', numberOfLines, fit }: { children: ReactNode; style?: StyleProp<TextStyle>; kind?: keyof typeof text; numberOfLines?: number; fit?: boolean }) {
  return (
    <Text style={[text[kind], style]} numberOfLines={fit ? 1 : numberOfLines} adjustsFontSizeToFit={fit} minimumFontScale={fit ? 0.6 : undefined}>
      {children}
    </Text>
  );
}

const text = StyleSheet.create({
  title: { color: C.ink, fontSize: 30, fontWeight: '700', letterSpacing: -0.8 },
  h2: { color: C.ink, fontSize: 19, fontWeight: '700', letterSpacing: -0.3 },
  body: { color: C.ink, fontSize: 15, lineHeight: 21 },
  sub: { color: C.sub, fontSize: 13.5, lineHeight: 19 },
  label: { color: C.sub, fontSize: 11, fontWeight: '600', letterSpacing: 1.2, textTransform: 'uppercase' },
  mono: { color: C.ink, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  big: { color: C.accentText, fontSize: 44, fontWeight: '800', letterSpacing: -1.5, fontVariant: ['tabular-nums'] },
});

/** Pressable with a short scale-down on press. */
export function Tap({ onPress, disabled, style, children, accessibilityLabel }: {
  onPress?: () => void; disabled?: boolean; style?: StyleProp<ViewStyle>; children: ReactNode; accessibilityLabel?: string;
}) {
  const [scale] = useState(() => new Animated.Value(1));
  const to = (v: number) => Animated.spring(scale, { toValue: v, useNativeDriver: true, speed: 40, bounciness: 6 }).start();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      onPressIn={() => to(0.97)}
      onPressOut={() => to(1)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}>
      <Animated.View style={[style, { transform: [{ scale }] }, disabled && { opacity: 0.45 }]}>{children}</Animated.View>
    </Pressable>
  );
}

export function Button({ label, onPress, kind = 'primary', busy, disabled, icon, style }: {
  label: string; onPress?: () => void; kind?: 'primary' | 'light' | 'ghost'; busy?: boolean; disabled?: boolean; icon?: ReactNode; style?: StyleProp<ViewStyle>;
}) {
  const k = btn[kind];
  const color = kind === 'light' ? C.bg : kind === 'primary' ? C.accentInk : C.ink;
  return (
    <Tap onPress={onPress} disabled={disabled || busy} style={[btn.base, k, style]} accessibilityLabel={label}>
      {busy ? <ActivityIndicator color={color} /> : icon}
      <Text style={[btn.text, { color }]}>{label}</Text>
    </Tap>
  );
}

const btn = StyleSheet.create({
  base: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Space.sm, paddingVertical: 15, paddingHorizontal: Space.xl, borderRadius: Radius.md },
  primary: { backgroundColor: C.accent },
  light: { backgroundColor: C.ink },
  ghost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: C.line2 },
  text: { fontSize: 15.5, fontWeight: '700' },
});

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Field(props: TextInputProps & { style?: StyleProp<TextStyle> }) {
  const [focus, setFocus] = useState(false);
  return (
    <TextInput
      placeholderTextColor="#5E6672"
      {...props}
      onFocus={(e) => { setFocus(true); props.onFocus?.(e); }}
      onBlur={(e) => { setFocus(false); props.onBlur?.(e); }}
      style={[s.field, focus && { borderColor: C.accentText }, props.multiline && { minHeight: 80, textAlignVertical: 'top' }, props.style]}
    />
  );
}

export function Chip({ label, color }: { label: string; color?: string }) {
  return (
    <View style={[s.chip, color ? { borderColor: color } : null]}>
      <Text style={[s.chipText, color ? { color } : null]}>{label}</Text>
    </View>
  );
}

export function Segmented<K extends string>({ value, options, onChange }: { value: K; options: [K, string][]; onChange: (k: K) => void }) {
  return (
    <View style={s.seg}>
      {options.map(([k, label]) => (
        <Pressable key={k} onPress={() => onChange(k)} style={[s.segBtn, value === k && s.segOn]} accessibilityRole="tab" accessibilityState={{ selected: value === k }}>
          <Text style={[s.segText, value === k && { color: C.bg }]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Note({ children, tone = 'sub' }: { children: ReactNode; tone?: 'sub' | 'warn' | 'bad' | 'good' }) {
  const color = tone === 'warn' ? C.amber : tone === 'bad' ? C.red : tone === 'good' ? C.green : C.sub;
  return <Text style={[s.note, { color }]}>{children}</Text>;
}

export function Row({ l, v, bold, color }: { l: string; v: string; bold?: boolean; color?: string }) {
  return (
    <View style={s.row}>
      <Text style={[s.rowL, bold && { color: C.ink, fontWeight: '700' }]}>{l}</Text>
      <Text style={[s.rowV, bold && { fontWeight: '800' }, color ? { color } : null]}>{v}</Text>
    </View>
  );
}

export const s = StyleSheet.create({
  card: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: Radius.xl, padding: Space.lg },
  field: { backgroundColor: C.surface2, borderWidth: 1, borderColor: C.line, borderRadius: Radius.sm + 2, paddingHorizontal: 13, paddingVertical: 12, color: C.ink, fontSize: 15 },
  chip: { borderWidth: 1, borderColor: C.line2, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  chipText: { color: C.ink, fontSize: 11.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  seg: { flexDirection: 'row', gap: 4, padding: 4, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: Radius.md, alignSelf: 'center' },
  segBtn: { paddingVertical: 9, paddingHorizontal: 15, borderRadius: Radius.sm },
  segOn: { backgroundColor: C.ink },
  segText: { color: C.sub, fontSize: 14, fontWeight: '600' },
  note: { fontSize: 13, lineHeight: 19, marginTop: Space.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: Space.md, paddingVertical: 5 },
  rowL: { color: C.sub, fontSize: 14, flexShrink: 1 },
  rowV: { color: C.ink, fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
