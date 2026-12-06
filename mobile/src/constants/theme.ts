/* Lowballer's visual language, same tokens as the web (app/page.jsx `C`):
   black / white / blue. Blue marks "your number" and actions — `accent` is
   the fill (white text on it), `accentText` the lighter blue that stays
   readable as text on black. Green / amber / red only carry meaning
   (verdicts, red-flag severity). */
export const C = {
  bg: '#0A0B0D',
  surface: '#121418',
  surface2: '#181B21',
  ink: '#F5F7FA',
  sub: '#8E96A3',
  line: '#22262E',
  line2: '#2F343E',
  accent: '#2E5BFF',
  accentInk: '#FFFFFF',
  accentText: '#6E92FF',
  green: '#3DDC97',
  amber: '#FFB547',
  red: '#FF6161',
  brand: '#2245C7', // the logo's arrow — too dark for text on black
} as const;

export const Space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 } as const;
export const Radius = { sm: 10, md: 14, lg: 18, xl: 22 } as const;

export const Font = {
  mono: 'Menlo',
} as const;
