/* Shared design tokens for the web pages (dark, black / white / blue).
   See CLAUDE.md "Look". */
export const C = {
  bg: "#0A0B0D", surface: "#121418", surface2: "#181B21", ink: "#F5F7FA", sub: "#8E96A3",
  line: "#22262E", line2: "#2F343E",
  accent: "#2E5BFF", accentInk: "#FFFFFF", accentText: "#6E92FF",
  green: "#3DDC97", amber: "#FFB547", red: "#FF6161",
};
export const mono = "'IBM Plex Mono','Courier New',monospace";
export const display = "'Space Grotesk','Inter',system-ui,sans-serif";
export const fmt = (n) => (n == null || isNaN(n) ? "—" : "$" + Math.round(n).toLocaleString());
