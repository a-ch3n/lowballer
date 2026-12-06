/* Money stays a number until display — same rule as the web's fmt(). */
export const fmt = (n: number | null | undefined): string =>
  n == null || Number.isNaN(n) ? '—' : '$' + Math.round(n).toLocaleString('en-US');

export const money = (cents: number): string => '$' + (cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100));

export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

export const range = (lo: number, hi: number): string =>
  Math.round(lo) === Math.round(hi) ? fmt(lo) : `${fmt(lo)} – ${fmt(hi)}`;

/** "$9,800 OBO" / "88k miles" → "9800" / "88000" for the numeric fields. */
export function digitsOf(v: unknown): string {
  const s = String(v ?? '').toLowerCase().replace(/,/g, '');
  const k = s.match(/(\d+(?:\.\d+)?)\s*k\b/);
  if (k) return String(Math.round(Number(k[1]) * 1000));
  return s.replace(/[^0-9]/g, '');
}
